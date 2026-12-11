import type {GeneratedFile, GenerateImageResult} from 'ai'

type TraceGeneratedFile = {
  data: Uint8Array
  mediaType: string
  providerMetadata?: GeneratedFile['providerMetadata']
}

function traceGeneratedFile(file: GeneratedFile): TraceGeneratedFile {
  return { data: file.uint8Array, mediaType: file.mediaType, providerMetadata: file.providerMetadata }
}

export function traceGenerateImageResult(result: GenerateImageResult) {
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

export function traceError(error: unknown, seen = new Set<unknown>()): unknown {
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

