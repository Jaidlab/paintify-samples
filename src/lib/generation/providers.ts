import type {ImageModel} from 'ai'
import * as models from '../../models.ts'
import {createHash, randomUUID} from 'node:crypto'
import {museImageFields} from '../museImage.ts'
const shapes = ['1:1', '1:2', '2:1', '1:4', '4:1', '1:8', '8:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '9:19.5', '19.5:9', '9:20', '20:9', '9:21', '21:9'] as const
export type Ratio = typeof shapes[number]
export type Size = '1K' | '2K'
export const ratios = new Set(shapes)
export const sizes = new Set<Size>(['1K', '2K'])
function ratioValue(ratio: Ratio) {
  const [width, height] = ratio.split(":").map(Number)
  return width! / height!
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
export type ImageData = { bytes: Uint8Array; mediaType: string }
type ImageResponse = {data?: Array<{b64_json?: string; mime_type?: string; media_type?: string; url?: string}>}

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

export function findUpstreamError(error: unknown, seen = new Set<unknown>()): UpstreamError | undefined {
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

export function isContentRejection(error: unknown) {
  const text = errorText(error)
  return [
    /content[-_: ]?moderated/i,
    /content[-_ ]?policy(?:[-_ ]?violation)?/i,
    /generated image rejected by content moderation/i,
    /responsible[-_ ]?ai[-_ ]?policy[-_ ]?violation/i,
    /(?:prompt|image|request|content).*?(?:rejected|blocked).*?(?:moderation|safety|policy)/i,
    /(?:rejected|blocked) (?:this|the|your) (?:prompt|image|request|content).*?(?:moderation|safety|policy)/i, // Gemini on OpenRouter
    /\bPROHIBITED_CONTENT\b/,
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

export function isNoImageResult(error: unknown) {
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

function fromBase64(data: string, mediaType?: string): ImageData {
  const bytes = Uint8Array.fromBase64(data)
  return { bytes, mediaType: mediaType?.startsWith("image/") ? mediaType : inferType(bytes) }
}

async function download(url: string, title: string): Promise<ImageData> {
  return upstream(async () => {
    const response = await fetch(url, {signal: AbortSignal.timeout(60_000)})
    if (!response.ok) throw new UpstreamError(`${title} download failed (${response.status})`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    const mediaType = response.headers.get("content-type")?.split(";", 1)[0]
    return { bytes, mediaType: mediaType?.startsWith("image/") ? mediaType : inferType(bytes) }
  })
}

function editBody({model, prompt, fields}: Request, image: ImageData) {
  // FormData serialization rewrites LF to CRLF in text fields. Keep the actual prompt identical to its trace and fingerprint.
  const boundary = 'paintify-' + randomUUID()
  const parts: (string | Uint8Array<ArrayBuffer>)[] = []
  for (const [key, value] of Object.entries({model, prompt, ...fields})) {
    parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`)
  }
  parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="image[]"; filename="image_0.${ext(image.mediaType)}"\r\nContent-Type: ${image.mediaType}\r\n\r\n`, new Uint8Array(image.bytes), `\r\n--${boundary}--\r\n`)
  return new Blob(parts, {type: 'multipart/form-data; boundary=' + boundary})
}

function jsonBody({model, prompt, fields}: Request, input: ImageData) {
  const image = {type: 'image_url', image_url: {url: `data:${input.mediaType};base64,${input.bytes.toBase64()}`}}
  return JSON.stringify({model, prompt, input_references: [image], ...fields})
}

async function send(request: Request, input: ImageData) {
  const {route, model} = request
  const body = route === 'edits' ? editBody(request, input) : jsonBody(request, input)
  const headers = new Headers({'Content-Type': typeof body === 'string' ? 'application/json' : body.type})
  const key = route === 'openrouter' ? env('OPENROUTER_API_KEY') : Bun.env.CLIPROXY_API_KEY
  if (key) headers.set('Authorization', 'Bearer ' + key)
  if (route === 'openrouter') {
    headers.set('HTTP-Referer', 'https://mage.build')
    headers.set('X-Title', 'Mage')
  }
  const target = endpoint(route)
  if (sha256(target) !== request.endpointSha256) throw new Error('Endpoint changed since preflight: ' + model)
  return upstream(async () => {
    const response = await fetch(target, {method: 'POST', headers, body, signal: AbortSignal.timeout(300_000)})
    if (!response.ok) throw new UpstreamError(`${model} failed (${response.status}): ${await response.text()}`)
    const result = await response.json() as ImageResponse
    const image = result.data?.[0]
    if (image?.b64_json) return fromBase64(image.b64_json, image.media_type ?? image.mime_type)
    const url = image?.url
    if (!url) throw new Error(`${model} returned no image`)
    const data = url.match(/^data:([^;,]+);base64,(.+)$/s)
    return data ? fromBase64(data[2]!, data[1]) : download(url, model)
  })
}

export type ModelId = keyof typeof models
export const modelIds = Object.keys(models) as ModelId[]
type Fields = Record<string, unknown>
type Route = 'edits' | 'openrouter'
function endpoint(route: Route) {
  if (route === 'openrouter') return Bun.env.OPENROUTER_IMAGE_ENDPOINT ?? 'https://openrouter.ai/api/v1/images'
  const base = (Bun.env.CLIPROXY_API_BASE_URL ?? 'http://10.0.0.22:8317/v1').replace(/\/+$/, '')
  return base + '/images/edits'
}
const supported: Record<ModelId, readonly Ratio[]> = {
  gpt: ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16', '21:9'],
  imagine: ['1:1', '3:4', '4:3', '9:16', '16:9', '2:3', '3:2', '9:19.5', '19.5:9', '9:20', '20:9', '1:2', '2:1'],
  gemini: ['1:1', '1:4', '1:8', '2:3', '3:2', '3:4', '4:1', '4:3', '4:5', '5:4', '8:1', '9:16', '16:9', '21:9'],
  mai: ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3'],
  muse: [...ratios],
  qwen: ['1:1', '1:2', '1:4', '2:1', '2:3', '3:2', '3:4', '4:1', '4:3', '4:5', '5:4', '9:16', '16:9'],
}

export const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex')
export type Upload = {width: number; height: number; mediaType: string; hash: string; file: string; conversion?: 'cached-jxl' | 'source-to-png'}
export type Request = {route: Route; model: string; endpointSha256: string; fields: Fields; prompt: string; inputSha256: string; mediaType: string}

/** what a request asks for besides the model and the upload: the take’s prompt and seed, the size and an optional ratio overriding the upload’s */
export type RequestOptions = {prompt: string; seed: number; size: Size; ratio?: Ratio}

/** These fields are both fingerprinted and sent; adapters never reconstruct the prompt or choose a second size. Models that accept a seed get the take’s. */
export function resolveRequest(id: ModelId, upload: Upload, {prompt, seed, size, ratio: override}: RequestOptions): Request {
  const ratio = nearestRatio(override ? ratioValue(override) : upload.width / upload.height, supported[id])
  const edits = {response_format: 'b64_json', n: '1'}
  const settings = (): [Route, Fields] => {
    switch (id) {
      case 'gpt': return ['edits', {...edits, size: gptSize(ratio, size), quality: 'high', output_format: 'png'}]
      case 'imagine': return ['edits', {...edits, aspect_ratio: ratio, resolution: '2k', quality: 'medium', output_format: 'png'}]
      case 'muse': return ['edits', {...edits, ...museImageFields({ratio, sourceSize: override ? undefined : upload})}]
      case 'gemini': return ['openrouter', {n: 1, resolution: size, aspect_ratio: ratio}]
      case 'mai': return ['openrouter', {n: 1, aspect_ratio: ratio}]
      case 'qwen': return ['openrouter', {n: 1, resolution: size, aspect_ratio: ratio, seed}]
    }
  }
  const [route, fields] = settings()
  return {route, model: models[id].upstreamId, endpointSha256: sha256(endpoint(route)), fields, prompt, inputSha256: upload.hash, mediaType: upload.mediaType}
}

export function imageModel(id: ModelId, request: Request, input: ImageData): ImageModel {
  const {model} = request
  return {
    specificationVersion: 'v4', provider: id, modelId: model, maxImagesPerCall: 1,
    async doGenerate() {
      const output = await send(request, input)
      return {images: [output.bytes], warnings: [], response: {timestamp: new Date(), modelId: model, headers: undefined}, providerMetadata: {paintify: {images: [{mediaType: output.mediaType}]}}}
    },
  }
}
