import * as models from '../src/models.ts'
import encodeJxl, { resolveJxlEncoder } from '../src/encodeJxl.ts'
import makePrompt from '../src/makePrompt.ts'
import { museImageFields, musePixelBudgetLabel } from '../src/lib/museImage.ts'
import { readCorpusEntries, type CorpusEntry } from '../src/lib/corpus/entries.ts'
import { prepareCorpusUploadInput, prepareUploadInput } from '../src/lib/corpus/prepareUpload.ts'
import type { PreparedCorpusInput } from '../src/lib/corpus/prepare.ts'
import styles, { type StyleId } from '../src/lib/styles.ts'
import { encode } from '@msgpack/msgpack'
import { generateImage, type GeneratedFile, type GenerateImageResult, type ImageModel } from 'ai'
import flattenString from 'flatten-string'

import { mkdir, readdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"
import { brotliCompress as brotliCompressCallback, constants as zlibConstants } from "node:zlib"
import sharp from "sharp"

const root = path.resolve(import.meta.dir, "..")

const brotliCompress = promisify(brotliCompressCallback)

type TraceGeneratedFile = {
  data: Uint8Array
  mediaType: string
  providerMetadata?: GeneratedFile['providerMetadata']
}

function traceGeneratedFile(file: GeneratedFile): TraceGeneratedFile {
  return { data: file.uint8Array, mediaType: file.mediaType, providerMetadata: file.providerMetadata }
}

function traceGenerateImageResult(result: GenerateImageResult) {
  return {
    image: traceGeneratedFile(result.image),
    images: result.images.map(traceGeneratedFile),
    calls: result.calls.map(call => ({
      images: call.images.map(traceGeneratedFile),
      providerMetadata: call.providerMetadata,
      response: call.response,
      warnings: call.warnings,
      usage: call.usage,
    })),
    warnings: result.warnings,
    responses: result.responses,
    providerMetadata: result.providerMetadata,
    usage: result.usage,
  }
}

function traceError(error: unknown, seen = new Set<unknown>()): unknown {
  if (error == null || typeof error !== 'object') return error
  if (seen.has(error)) return '[Circular]'
  seen.add(error)
  if (error instanceof Error) {
    return Object.fromEntries(Object.getOwnPropertyNames(error).map(key => {
      const value = (error as unknown as Record<string, unknown>)[key]
      return [key, traceError(value, seen)]
    }))
  }
  if (Array.isArray(error)) return error.map(value => traceError(value, seen))
  if (error instanceof Uint8Array || error instanceof Date) return error
  return Object.fromEntries(Object.entries(error).map(([key, value]) => [key, traceError(value, seen)]))
}

async function writeTrace(outputDir: string, outputStem: string, trace: unknown) {
  const packed = encode(trace)
  const compressed = await brotliCompress(packed, {
    params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
  })
  for (let index = 1; ; index++) {
    const suffix = index === 1 ? '' : `_${index}`
    const outputPath = path.join(outputDir, `${outputStem}${suffix}.msgpack.br`)
    try {
      await writeFile(outputPath, compressed, { flag: 'wx' })
      return outputPath
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
      throw error
    }
  }
}

type Ratio = "1:1" | "1:2" | "2:1" | "1:4" | "4:1" | "1:8" | "8:1" | "2:3" | "3:2" | "3:4" | "4:3" | "4:5" | "5:4" | "9:16" | "16:9" | "9:19.5" | "19.5:9" | "9:20" | "20:9" | "9:21" | "21:9"
type Size = "1K" | "2K"
type InputConfig = { style: StyleId; ratio?: Ratio; size: Size; attributes?: string[] }
// sourceSize is set when no ratio override exists, so models accepting arbitrary ratios can keep the input shape exactly.
type ResolvedConfig = Omit<InputConfig, "size" | "ratio"> & { ratio: Ratio; sourceSize?: { width: number; height: number } }
// source records where an input image came from and does not affect generation.
type InputOverride = Partial<InputConfig> & { source?: string }

type BuildOptions = { onlyModels: Set<string>; onlyImages: Set<string>; resilient: boolean; prepareOnly: boolean; attributes?: string[]; style?: StyleId; inputDir?: string; outputDir?: string }

function modelTitle(model: models.Model) {
  if (typeof model.title === 'string') return model.title
  const { provider, brand, family, version, variant, modifier } = model.title
  return flattenString.spaced(provider, brand, family, version, variant, modifier)
}

function parseBuildOptions(argv = Bun.argv.slice(2)): BuildOptions {
  const result: BuildOptions = { onlyModels: new Set(), onlyImages: new Set(), resilient: false, prepareOnly: false }
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index]!
    if (argument === "--prepare-only") {
      result.prepareOnly = true
      continue
    }
    if (argument === "--resilient") {
      result.resilient = true
      continue
    }
    const separator = argument.indexOf("=")
    const flag = separator === -1 ? argument : argument.slice(0, separator)
    const inlineValue = separator === -1 ? undefined : argument.slice(separator + 1)
    if (flag === "--input-dir" || flag === "--output-dir") {
      const value = inlineValue ?? argv[++index]
      if (!value || value.startsWith("--")) throw new Error(`${flag} requires a directory path`)
      result[flag === "--input-dir" ? "inputDir" : "outputDir"] = value
      continue
    }
    if (flag === "--attributes") {
      const value = inlineValue ?? argv[++index]
      if (!value || value.startsWith("--")) throw new Error('--attributes requires comma-separated attributes')
      const attributes = value.split(',').map(entry => entry.trim())
      if (attributes.some(attribute => !attribute || !/^[a-zA-Z0-9 -]+$/.test(attribute))) throw new Error('Attributes must contain letters, numbers, spaces or hyphens')
      result.attributes = attributes
      continue
    }
    if (flag === "--style") {
      const value = inlineValue ?? argv[++index]
      if (!value || !Object.hasOwn(styles, value)) throw new Error(`--style requires one of: ${Object.keys(styles).join(", ")}`)
      result.style = value as StyleId
      continue
    }
    const target = flag === "--only-model" ? result.onlyModels : flag === "--only-image" ? result.onlyImages : undefined
    if (!target) throw new Error(`Unknown argument: ${argument}`)
    const value = inlineValue ?? argv[++index]
    if (!value || value.startsWith("--")) throw new Error(`${flag} requires a comma-separated value`)
    const entries = value.split(",").map(entry => entry.trim()).filter(Boolean)
    if (!entries.length) throw new Error(`${flag} requires at least one value`)
    for (const entry of entries) target.add(entry)
  }
  return result
}

const buildOptions = parseBuildOptions()
const defaultCorpus = path.resolve(root, "src/corpus")
const inputRoot = path.resolve(root, buildOptions.inputDir ?? defaultCorpus)
const cacheRoot = path.resolve(root, "out/cache/corpus")
const outputRoot = path.resolve(root, buildOptions.outputDir ?? "out/generated")
const inputConfigPath = inputRoot + ".yml"
const defaults: Omit<InputConfig, "ratio"> = { style: "painting", size: "2K" }
const ratios = new Set<Ratio>(["1:1", "1:2", "2:1", "1:4", "4:1", "1:8", "8:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "9:19.5", "19.5:9", "9:20", "20:9", "9:21", "21:9"])
const sizes = new Set<Size>(["1K", "2K"])

async function readInputOverrides(): Promise<Record<string, InputOverride>> {
  if (!(await Bun.file(inputConfigPath).exists())) return {}
  const parsed = Bun.YAML.parse(await Bun.file(inputConfigPath).text()) as unknown
  if (parsed == null) return {}
  if (typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`Invalid ${path.relative(root, inputConfigPath)}: expected an object`)

  const result: Record<string, InputOverride> = {}
  for (const [name, value] of Object.entries(parsed)) {
    if (typeof value !== "object" || value == null || Array.isArray(value)) throw new Error(`Invalid config for input ${name}: expected an object`)
    const entry = value as Record<string, unknown>
    const unknownKeys = Object.keys(entry).filter(key => !["style", "ratio", "size", "source"].includes(key))
    if (unknownKeys.length) throw new Error(`Unknown config key(s) for input ${name}: ${unknownKeys.join(", ")}`)
    if (entry.source !== undefined && typeof entry.source !== "string") throw new Error(`Invalid source for input ${name}: expected a string`)
    if (entry.style !== undefined && !(typeof entry.style === "string" && Object.hasOwn(styles, entry.style))) throw new Error(`Unknown style for input ${name}: ${String(entry.style)}`)
    if (entry.ratio !== undefined && !ratios.has(entry.ratio as Ratio)) throw new Error(`Unsupported ratio for input ${name}: ${String(entry.ratio)}`)
    if (entry.size !== undefined && !sizes.has(entry.size as Size)) throw new Error(`Unsupported size for input ${name}: ${String(entry.size)}`)
    result[name] = entry as InputOverride
  }
  return result
}

function ratioValue(ratio: Ratio) {
  const [width, height] = ratio.split(":").map(Number)
  return width / height
}

function nearestRatio(target: number, supported: readonly Ratio[]) {
  return supported.reduce((best, candidate) =>
    Math.abs(Math.log(ratioValue(candidate) / target)) < Math.abs(Math.log(ratioValue(best) / target)) ? candidate : best
  )
}

function gptSize(ratio: Ratio, size: Size) {
  const targetLongEdge = size === "2K" ? 2048 : 1024
  const value = ratioValue(ratio)
  let width = value >= 1 ? targetLongEdge : targetLongEdge * value
  let height = value >= 1 ? targetLongEdge / value : targetLongEdge
  const minArea = 655_360
  if (width * height < minArea) {
    const scale = Math.sqrt(minArea / (width * height))
    width *= scale
    height *= scale
  }
  const round16 = (dimension: number) => Math.round(dimension / 16) * 16
  return `${round16(width)}x${round16(height)}`
}

type ImageData = { bytes: Uint8Array; mediaType: string }
type ProxyResponse = { data?: Array<{ b64_json?: string; mime_type?: string; url?: string }> }
type ProxyChatResponse = { choices?: Array<{ message?: { images?: Array<{ image_url?: { url?: string } }> } }> }
type OpenRouterImageResponse = { data?: Array<{ b64_json?: string; media_type?: string; url?: string }> }

function env(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} environment variable is required`)
  return value
}

function inferType(bytes: Uint8Array) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png"
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg"
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp"
  if (bytes[0] === 0xff && bytes[1] === 0x0a) return "image/jxl"
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return "image/gif"
  return "application/octet-stream"
}

class UpstreamError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'UpstreamError'
  }
}

function findUpstreamError(error: unknown, seen = new Set<unknown>()): UpstreamError | undefined {
  if (error instanceof UpstreamError) return error
  if (error == null || typeof error !== 'object' || seen.has(error)) return undefined
  seen.add(error)
  const candidate = error as { cause?: unknown; errors?: unknown[] }
  const cause = findUpstreamError(candidate.cause, seen)
  if (cause) return cause
  for (const child of candidate.errors ?? []) {
    const result = findUpstreamError(child, seen)
    if (result) return result
  }
  return undefined
}

async function upstream<T>(operation: () => Promise<T>) {
  try {
    return await operation()
  } catch (error) {
    if (error instanceof UpstreamError) throw error
    throw new UpstreamError(errorText(error), { cause: error })
  }
}

function errorText(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const details = [error.name, error.message]
  const extra = error as Error & { cause?: unknown; responseBody?: unknown; data?: unknown }
  for (const value of [extra.cause, extra.responseBody, extra.data]) {
    if (value == null) continue
    if (typeof value === "string") details.push(value)
    else {
      try { details.push(JSON.stringify(value)) } catch {}
    }
  }
  return details.join("\n")
}

function isContentRejection(error: unknown) {
  const text = errorText(error)
  return [
    /content[-_: ]?moderated/i,
    /content[-_ ]?policy(?:[-_ ]?violation)?/i,
    /generated image rejected by content moderation/i,
    /responsible[-_ ]?ai[-_ ]?policy[-_ ]?violation/i,
    /(?:prompt|image|request|content).*?(?:rejected|blocked).*?(?:moderation|safety|policy)/i,
    /(?:moderation|safety|policy).*?(?:rejected|blocked)/i,
    /green net check failed/i,
    /inappropriate content/i,
    /(?:violat(?:e|ed|ion)|breach(?:ed)?).*?(?:safety|content|imagegen).*?polic(?:y|ies)/i,
    /(?:safety|content|imagegen).*?polic(?:y|ies).*?(?:violat(?:e|ed|ion)|breach(?:ed)?)/i,
    /output image may be related to copyright restrictions/i,
    /related to copyright restrictions/i,
    /copyright restrictions?/i,
    /(?:output|image|request|content).*?(?:blocked|rejected|failed).*?copyright/i,
  ].some(pattern => pattern.test(text))
}

function isNoImageResult(error: unknown) {
  return /returned no image/i.test(errorText(error))
}

function ext(mediaType: string) {
  const type = mediaType.split(";", 1)[0]!.toLowerCase()
  const known: Record<string, string> = {
    "image/avif": "avif", "image/bmp": "bmp", "image/gif": "gif", "image/jpeg": "jpg",
    "image/jxl": "jxl", "image/png": "png", "image/tiff": "tif", "image/webp": "webp",
  }
  const result = known[type] ?? type.match(/^image\/([a-z0-9.+-]+)$/)?.[1]
  if (!result) throw new Error(`Unsupported image media type: ${mediaType}`)
  return result
}

async function readInput(filename: string): Promise<ImageData> {
  const bytes = new Uint8Array(await Bun.file(filename).arrayBuffer())
  const mediaType = inferType(bytes)
  if (!mediaType.startsWith("image/")) throw new Error(`Unsupported input image: ${filename}`)
  return { bytes, mediaType }
}

function fromBase64(data: string, mediaType?: string): ImageData {
  const bytes = Uint8Array.fromBase64(data)
  return { bytes, mediaType: mediaType?.startsWith("image/") ? mediaType : inferType(bytes) }
}

async function download(url: string, title: string): Promise<ImageData> {
  return upstream(async () => {
    const response = await fetch(url)
    if (!response.ok) throw new UpstreamError(`${title} download failed (${response.status})`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    const mediaType = response.headers.get("content-type")?.split(";", 1)[0]
    return { bytes, mediaType: mediaType?.startsWith("image/") ? mediaType : inferType(bytes) }
  })
}

async function proxyEdit(title: string, model: string, requestPrompt: string, images: ImageData[], fields: Record<string, string>) {
  const body = new FormData()
  for (const [key, value] of Object.entries({ model, prompt: requestPrompt, response_format: "b64_json", ...fields })) body.append(key, value)
  body.append("n", "1")
  for (const [i, image] of images.entries()) {
    const bytes = new Uint8Array(image.bytes)
    body.append("image[]", new Blob([bytes.buffer], { type: image.mediaType }), `image_${i}.${ext(image.mediaType)}`)
  }
  const headers = new Headers()
  if (process.env.CLIPROXY_API_KEY) headers.set("Authorization", `Bearer ${process.env.CLIPROXY_API_KEY}`)
  const base = (process.env.CLIPROXY_API_BASE_URL ?? "http://10.0.0.22:8317/v1").replace(/\/+$/, "")
  return upstream(async () => {
    const response = await fetch(`${base}/images/edits`, { method: "POST", headers, body })
    if (!response.ok) throw new UpstreamError(`${title} failed (${response.status}): ${await response.text()}`)
    const image = ((await response.json()) as ProxyResponse).data?.[0]
    if (image?.b64_json) return fromBase64(image.b64_json, image.mime_type)
    if (image?.url) return download(image.url, title)
    throw new Error(`${title} returned no image`)
  })
}

const gptProxy = (input: ImageData, config: ResolvedConfig, size: Size) => proxyEdit(
  `${modelTitle(models.gpt)} (CLIProxy)`, models.gpt.upstreamId, makePrompt(config), [input],
  { size: gptSize(config.ratio, size), quality: "high", output_format: "png" },
)

const imagineProxy = (input: ImageData, config: ResolvedConfig) => proxyEdit(
  `${modelTitle(models.imagine)} (CLIProxy)`, models.imagine.upstreamId, makePrompt(config), [input],
  { aspect_ratio: config.ratio, resolution: "2k", quality: "medium", output_format: "png" },
)

async function proxyChatImage(title: string, model: string, input: ImageData, requestPrompt: string, config: ResolvedConfig, size: Size) {
  const headers = new Headers({ "Content-Type": "application/json" })
  if (process.env.CLIPROXY_API_KEY) headers.set("Authorization", `Bearer ${process.env.CLIPROXY_API_KEY}`)
  const base = (process.env.CLIPROXY_API_BASE_URL ?? "http://10.0.0.22:8317/v1").replace(/\/+$/, "")
  return upstream(async () => {
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: [{
          role: "user",
          content: [
            { type: "text", text: requestPrompt },
            { type: "image_url", image_url: { url: `data:${input.mediaType};base64,${input.bytes.toBase64()}` } },
          ],
        }],
        temperature: 0,
        modalities: ["text", "image"],
        image_config: { aspect_ratio: config.ratio, image_size: size },
      }),
    })
    if (!response.ok) throw new UpstreamError(`${title} failed (${response.status}): ${await response.text()}`)
    const url = ((await response.json()) as ProxyChatResponse).choices?.[0]?.message?.images?.[0]?.image_url?.url
    if (!url) throw new Error(`${title} returned no image`)
    const data = url.match(/^data:([^;,]+);base64,(.+)$/s)
    if (data) return fromBase64(data[2]!, data[1])
    return download(url, title)
  })
}

const nanoBanana = (input: ImageData, config: ResolvedConfig, size: Size) => proxyChatImage(
  `${modelTitle(models.gemini)} (CLIProxy)`, models.gemini.upstreamId, input, makePrompt(config), config, size,
)

async function openRouterImage(title: string, model: string, input: ImageData, requestPrompt: string, fields: Record<string, unknown>) {
  const apiKey = env("OPENROUTER_API_KEY")
  return upstream(async () => {
    const response = await fetch(process.env.OPENROUTER_IMAGE_ENDPOINT ?? "https://openrouter.ai/api/v1/images", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://mage.build",
        "X-Title": "Mage",
      },
      body: JSON.stringify({
        model,
        prompt: requestPrompt,
        n: 1,
        input_references: [{
          type: "image_url",
          image_url: { url: `data:${input.mediaType};base64,${input.bytes.toBase64()}` },
        }],
        ...fields,
      }),
    })
    if (!response.ok) throw new UpstreamError(`${title} failed (${response.status}): ${await response.text()}`)
    const image = ((await response.json()) as OpenRouterImageResponse).data?.[0]
    if (image?.b64_json) return fromBase64(image.b64_json, image.media_type)
    if (image?.url) return download(image.url, title)
    throw new Error(`${title} returned no image`)
  })
}

async function mai(input: ImageData, config: ResolvedConfig) {
  const normalizedInput = ["image/jpeg", "image/png"].includes(input.mediaType)
    ? input
    : { bytes: new Uint8Array(await sharp(input.bytes).png().toBuffer()), mediaType: "image/png" }
  return openRouterImage(
    modelTitle(models.mai), models.mai.upstreamId, normalizedInput, makePrompt(config),
    { aspect_ratio: config.ratio },
  )
}

const muse = (input: ImageData, config: ResolvedConfig) => proxyEdit(
  `${modelTitle(models.muse)} (CLIProxy)`, models.muse.upstreamId, makePrompt(config), [input],
  museImageFields(config),
)

const qwen = (input: ImageData, config: ResolvedConfig, size: Size) => openRouterImage(
  modelTitle(models.qwen), models.qwen.upstreamId, input, makePrompt(config),
  { resolution: size, aspect_ratio: config.ratio, seed: 1 },
)

type ModelId = keyof typeof models
type Candidate = (input: ImageData, config: ResolvedConfig, size: Size) => Promise<ImageData>

function makeAiImageModel(modelId: ModelId, generate: Candidate, config: ResolvedConfig, size: Size): ImageModel {
  const model = models[modelId]
  return {
    specificationVersion: 'v4',
    provider: typeof model.title === 'string' ? modelId : model.title.provider,
    modelId: model.upstreamId,
    maxImagesPerCall: 1,
    async doGenerate(options) {
      const file = options.files?.[0]
      if (!file || file.type !== 'file') throw new Error(`Missing input image for model ${modelId}`)
      const input: ImageData = {
        bytes: typeof file.data === 'string' ? Uint8Array.fromBase64(file.data) : file.data,
        mediaType: file.mediaType,
      }
      const output = await generate(input, config, size)
      return {
        images: [output.bytes],
        warnings: [],
        response: { timestamp: new Date(), modelId: model.upstreamId, headers: undefined },
        providerMetadata: { paintify: { images: [{ mediaType: output.mediaType }] } },
      }
    },
  }
}

const candidates = { gpt: gptProxy, imagine: imagineProxy, mai, gemini: nanoBanana, qwen, muse } satisfies Record<ModelId, Candidate>
const modelIds = Object.keys(models) as ModelId[]
type CandidateName = ModelId

const unknownModels = [...buildOptions.onlyModels].filter(model => !modelIds.includes(model as ModelId))
if (unknownModels.length) throw new Error(`Unknown model(s): ${unknownModels.join(", ")}. Available models: ${modelIds.join(", ")}`)
const selectedCandidates = modelIds
  .filter(model => !buildOptions.onlyModels.size || buildOptions.onlyModels.has(model))
  .map(model => [model, candidates[model]] as const)

const supportedRatios: Record<CandidateName, readonly Ratio[]> = {
  gpt: ["1:1", "3:2", "2:3", "4:3", "3:4", "16:9", "9:16", "21:9"],
  imagine: ["1:1", "3:4", "4:3", "9:16", "16:9", "2:3", "3:2", "9:19.5", "19.5:9", "9:20", "20:9", "1:2", "2:1"],
  gemini: ["1:1", "1:4", "1:8", "2:3", "3:2", "3:4", "4:1", "4:3", "4:5", "5:4", "8:1", "9:16", "16:9", "21:9"],
  mai: ["1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3"],
  muse: ["1:1", "1:2", "2:1", "1:4", "4:1", "1:8", "8:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "9:19.5", "19.5:9", "9:20", "20:9", "9:21", "21:9"],
  qwen: ["1:1", "1:2", "1:4", "2:1", "2:3", "3:2", "3:4", "4:1", "4:3", "4:5", "5:4", "9:16", "16:9"],
}
const imageExtensions = new Set([".avif", ".bmp", ".gif", ".jpeg", ".jpg", ".jxl", ".png", ".tif", ".tiff", ".webp"])
type GenerationInput = { name: string; inputPath: string; corpus?: CorpusEntry }
const corpusEntries = await readCorpusEntries(inputRoot)
const inputs: GenerationInput[] = []
if (inputRoot === defaultCorpus || corpusEntries.length) {
  for (const corpus of corpusEntries) inputs.push({ name: corpus.id, inputPath: corpus.imagePath ?? path.join(inputRoot, corpus.id, 'meta.ts'), corpus })
} else {
  // Explicit alternate input directories still support the old flat-image layout.
  for await (const relative of new Bun.Glob("**/*").scan({ cwd: inputRoot, onlyFiles: true })) {
    if (imageExtensions.has(path.extname(relative).toLowerCase())) inputs.push({ name: path.parse(relative).name, inputPath: path.resolve(inputRoot, relative) })
  }
}
inputs.sort((a, b) => a.name.localeCompare(b.name, 'en'))
if (!inputs.length) throw new Error(`No input files found in ${inputRoot}`)

const inputOverrides = await readInputOverrides()
const inputNames = inputs.map(input => input.name)
const duplicateNames = [...new Set(inputNames.filter((name, index) => inputNames.indexOf(name) !== index))]
if (duplicateNames.length) throw new Error(`Duplicate input basename(s): ${duplicateNames.join(", ")}`)
const unknownInputs = Object.keys(inputOverrides).filter(name => !inputNames.includes(name))
if (unknownInputs.length) throw new Error(`Config found for missing input(s): ${unknownInputs.join(", ")}`)
const unknownImages = [...buildOptions.onlyImages].filter(name => !inputNames.includes(name))
if (unknownImages.length) throw new Error(`Unknown image(s): ${unknownImages.join(", ")}. Available images: ${inputNames.join(", ")}`)
const selectedInputs = inputs.filter(({name}) => !buildOptions.onlyImages.size || buildOptions.onlyImages.has(name))

for (const {name, inputPath, corpus} of selectedInputs) {
  const { source: _source, ...inputOverride } = inputOverrides[name] ?? {}
  const config = { ...defaults, ...inputOverride, ...(buildOptions.style ? { style: buildOptions.style } : {}), attributes: buildOptions.attributes }
  const { size, ...shapeConfig } = config
  console.log(`\n${path.relative(root, inputPath)} (${config.style})`)
  // Prepare even when generation outputs already exist so the current framing is always cached.
  const croppedUpload = corpus ? await prepareCorpusUploadInput(corpus, cacheRoot) : path.extname(inputPath).toLowerCase() === '.jxl' ? await prepareCorpusUploadInput({id: name, imagePath: inputPath}, cacheRoot) : undefined
  const input = croppedUpload ?? await prepareUploadInput(await readInput(inputPath), path.join(cacheRoot, name, 'upload'))
  const prepared = 'cachePath' in input ? input as PreparedCorpusInput : undefined
  const metadata = prepared ?? await sharp(input.bytes).metadata()
  if (!metadata.width || !metadata.height) throw new Error(`Could not determine dimensions for ${path.relative(root, inputPath)}`)
  if (prepared) console.log(`  ${prepared.cacheHit ? 'cached input' : 'prepared input'}: ${path.relative(root, prepared.cachePath)}`)
  console.log(`  input ratio: ${metadata.width}x${metadata.height} = ${(metadata.width / metadata.height).toFixed(4)}`)
  if (buildOptions.prepareOnly) continue
  const outputDir = path.join(outputRoot, name)
  await mkdir(outputDir, { recursive: true })
  const outputStem = (candidate: CandidateName) => `${name}.${candidate}.${config.style}${config.attributes ? `.${config.attributes.map(attribute => attribute.toLowerCase().replaceAll(/ +/g, "-")).join("+")}` : ""}`
  const existingOutputs = new Set((await readdir(outputDir, { withFileTypes: true }))
    .filter(entry => entry.isFile() && imageExtensions.has(path.extname(entry.name).toLowerCase()))
    .map(entry => path.parse(entry.name).name))
  const pendingCandidates = selectedCandidates.filter(([candidate]) => {
    if (!existingOutputs.has(outputStem(candidate))) return true
    console.log(`  ${candidate}: skipped (already exists)`)
    return false
  })
  if (!pendingCandidates.length) continue
  const jxlEncoder = resolveJxlEncoder()
  const targetRatio = config.ratio ? ratioValue(config.ratio) : metadata.width / metadata.height
  const selectedRatios = Object.fromEntries(selectedCandidates.map(([candidate]) => [candidate, nearestRatio(targetRatio, supportedRatios[candidate as CandidateName])])) as Partial<Record<CandidateName, Ratio>>
  console.log(`  output ratios: ${Object.entries(selectedRatios).map(([candidate, ratio]) => `${candidate}=${candidate === "muse" && !config.ratio ? "exact" : ratio}`).join(", ")}`)
  await Promise.all(pendingCandidates.map(async ([candidate, generate]) => {
    const ratio = selectedRatios[candidate as CandidateName]
    if (!ratio) throw new Error(`No ratio selected for model ${candidate}`)
    const resolvedConfig: ResolvedConfig = { ...shapeConfig, ratio, ...(config.ratio ? {} : { sourceSize: { width: metadata.width!, height: metadata.height! } }) }
    const museFields = candidate === "muse" ? museImageFields(resolvedConfig) : undefined
    const resolution = candidate === "imagine" ? "2K" : candidate === "mai" ? undefined : size
    const generationLabel = museFields
      ? `shape ${museFields.size}, fixed ${musePixelBudgetLabel}, reasoning ${museFields.reasoning_strength}`
      : [ratio, resolution].filter(Boolean).join(", ")
    console.log(`  ${candidate}: generating (${generationLabel})`)
    const prompt = makePrompt(resolvedConfig)
    const aiInput = {
      model: { provider: typeof models[candidate].title === 'string' ? candidate : models[candidate].title.provider, modelId: models[candidate].upstreamId },
      prompt: { text: prompt, images: [{ data: input.bytes, mediaType: input.mediaType }] },
      n: 1,
      aspectRatio: ratio,
      ...(museFields ? { size: museFields.size, requestFields: museFields } : {}),
      maxRetries: 0,
    } as const
    try {
      const result = await generateImage({
        model: makeAiImageModel(candidate, generate, resolvedConfig, size),
        prompt: { text: prompt, images: [input.bytes] },
        n: 1,
        aspectRatio: ratio,
        maxRetries: 0,
      })
      const tracePath = await writeTrace(outputDir, outputStem(candidate), { input: aiInput, result: traceGenerateImageResult(result) })
      const output = result.image
      const outputPath = path.join(outputDir, `${outputStem(candidate)}.jxl`)
      const encoded = await encodeJxl(output.uint8Array, output.mediaType, jxlEncoder)
      await writeFile(outputPath, new Uint8Array(encoded))
      console.log(`  ${candidate}: ${path.relative(root, outputPath)} (image/jxl)`)
      console.log(`  ${candidate}: trace ${path.relative(root, tracePath)}`)
    } catch (error) {
      const tracePath = await writeTrace(outputDir, outputStem(candidate), { input: aiInput, error: traceError(error) })
      console.warn(`  ${candidate}: trace ${path.relative(root, tracePath)}`)
      if (isContentRejection(error)) {
        console.warn(`  ${candidate}: skipped (content rejected)`)
        return
      }
      if (isNoImageResult(error)) {
        console.warn(`  ${candidate}: skipped (no image returned)`)
        return
      }
      const upstreamError = findUpstreamError(error)
      if (buildOptions.resilient && upstreamError) {
        console.warn(`  ${candidate}: skipped (upstream error: ${upstreamError.message})`)
        return
      }
      throw error
    }
  }))
}
