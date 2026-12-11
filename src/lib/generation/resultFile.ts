import {decode, decodeArrayStream, DecodeError, encode} from '@msgpack/msgpack'

import {writeCache} from '../corpus/cache.ts'
import {isSeed, resultSchema, styleIdFor} from './schema.ts'
import type {Variant} from './variants.ts'

export type ResultSlot = {corpusId: string; styleId: string; modelId: string; seed: number; variant: Pick<Variant, 'kind' | 'id'>; fingerprint: string}
export type ResultHeader = ResultSlot & {schema: typeof resultSchema; request: {inputSha256: string}; outputSha256?: string; traceBytes: number}
const digest = /^[a-f0-9]{64}$/
const positiveInteger = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0

/** One ordinary MessagePack array: [metadata, trace]. Encode separately so discovery need not read provider image bytes. */
export async function writeResultFile<T extends Omit<ResultHeader, 'traceBytes'>>(file: string, metadata: T, trace: unknown) {
  const body = encode(trace)
  const head = encode({...metadata, traceBytes: body.length})
  await writeCache(file, Buffer.concat([Uint8Array.of(0x92), head, body]))
}

export async function readResultHeader(filename: string): Promise<ResultHeader | undefined> {
  const file = Bun.file(filename)
  if (!await file.exists()) return
  try {
    for await (const first of decodeArrayStream(file.stream())) {
      const h = first as Partial<ResultHeader> | null
      if (h?.schema !== resultSchema || typeof h.corpusId !== 'string' || typeof h.modelId !== 'string' || !isSeed(h.seed)) return
      if (!h.variant || !['style', 'orb', 'prompt'].includes(h.variant.kind) || typeof h.variant.id !== 'string' || h.styleId !== styleIdFor(h.variant)) return
      if (!digest.test(h.fingerprint ?? '') || !digest.test(h.request?.inputSha256 ?? '')) return
      if (h.outputSha256 !== undefined && !digest.test(h.outputSha256)) return
      // A killed write or truncated copy is not a completed take, even if its header survived.
      if (!positiveInteger(h.traceBytes) || file.size !== 1 + encode(h).length + h.traceBytes) return
      return h as ResultHeader
    }
  } catch (error) {
    if (!(error instanceof RangeError || error instanceof DecodeError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

export async function readResultInput(filename: string) {
  const [, trace] = decode(await Bun.file(filename).bytes()) as [ResultHeader, {input: {prompt: {images: {data: Uint8Array}[]}}}]
  return trace.input.prompt.images[0]?.data
}
