import type {ModelId, Request, Upload} from './providers.ts'
import type {Variant} from './variants.ts'
import type {ResultStore} from './ResultStore.ts'

import {generateImage} from 'ai'
import sharp from 'sharp'

import encodeJxl, {resolveJxlEncoder} from '../../encodeJxl.ts'
import {writeCache} from '../corpus/cache.ts'
import {uploadPngFromJxl} from '../corpus/jxlCache.ts'
import {findUpstreamError, imageModel, isContentRejection, isNoImageResult, sha256} from './providers.ts'
import {traceError, traceGenerateImageResult} from './trace.ts'
import {writeResultFile} from './resultFile.ts'

import {resultSchema, styleIdFor} from './schema.ts'
/** One take: the seed names its folder and is what sampled prompts and seeded providers were given. */
export type Job = {corpusId: string; modelId: ModelId; variant: Variant; seed: number; request: Request; upload: Upload; lossless: boolean}
export const jsonBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value, null, 2) + '\n')

export function artifactMetadata(job: Job) {
  const {request, variant, modelId, seed, corpusId} = job
  const storageFormat = job.lossless ? 'jxl-lossless-v1' : 'jxl-q90-v1'
  // JSON object key order is not a request setting.
  const fingerprint = sha256(JSON.stringify({request, storageFormat}, (_, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, (value as Record<string, unknown>)[key]])) : value))
  return {schema: resultSchema, corpusId, styleId: styleIdFor(variant), modelId, seed, variant, request, fingerprint, storageFormat} as const
}

export async function runJob(job: Job, store: ResultStore, resilient: boolean) {
  const metadata = artifactMetadata(job)
  const {request, upload, modelId} = job
  return store.withSlot(metadata, async stem => {
    const encoder = resolveJxlEncoder()
    const stored = await Bun.file(upload.file).bytes()
    const bytes = upload.conversion === 'cached-jxl' ? await uploadPngFromJxl(stored) : upload.conversion === 'source-to-png' ? await sharp(stored).png().toBuffer() : stored
    if (sha256(bytes) !== upload.hash) throw new Error('Upload changed since preflight: ' + upload.file)
    const image = {bytes, mediaType: upload.mediaType}
    const input = {request, prompt: {text: request.prompt, images: [{data: bytes, mediaType: upload.mediaType}]}, n: 1, maxRetries: 0}
    const start = Date.now()
    const header = {...metadata, inputSize: {width: upload.width, height: upload.height}}
    const timing = () => ({elapsedMs: Date.now() - start, completedAt: new Date().toISOString()})
    let result
    try {
      result = await generateImage({model: imageModel(modelId, request, image), prompt: {text: request.prompt, images: [bytes]}, n: 1, maxRetries: 0})
    } catch (error) {
      await writeResultFile(stem + '.msgpack', {...header, ...timing()}, {input, error: traceError(error)})
      if (isContentRejection(error)) return 'rejected' as const
      if (isNoImageResult(error)) return 'noImage' as const
      if (resilient && findUpstreamError(error)) return 'upstreamError' as const
      throw error
    }
    const output = result.image
    const trace = {input, result: traceGenerateImageResult(result)}
    let encoded: Uint8Array, outputSize: {width: number; height: number}
    try {
      const {width, height} = await sharp(output.uint8Array).metadata()
      if (!width || !height) throw new Error('Invalid generated image')
      outputSize = {width, height}
      encoded = new Uint8Array(await encodeJxl(output.uint8Array, output.mediaType, encoder, job.lossless))
      if (!encoded.length) throw new Error('Empty JXL output')
    } catch (error) {
      await writeResultFile(stem + '.msgpack', {...header, ...timing()}, {...trace, error: traceError(error)})
      throw error
    }
    // The JXL is the commit marker: a visible shot always has its complete trace first.
    await writeResultFile(stem + '.msgpack', {...header, ...timing(), outputSize, outputSha256: sha256(encoded)}, trace)
    await writeCache(stem + '.jxl', encoded)
    return 'generated' as const
  })
}
