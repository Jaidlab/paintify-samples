export async function decodeImage(blob: Blob, signal: AbortSignal): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob)
  } catch (error) {
    if (!await isJxl(blob)) {
      throw error
    }
  }
  signal.throwIfAborted()
  // Only load the WASM decoder if this browser cannot decode the JXL itself.
  const worker = new Worker(new URL('jxl.worker.js', import.meta.url), {type: 'module'})
  const {promise, resolve, reject} = Promise.withResolvers<ImageBitmap>()
  const abort = () => reject(signal.reason)
  try {
    signal.addEventListener('abort', abort, {once: true})
    worker.onmessage = ({data}: MessageEvent<ImageBitmap | string>) => typeof data === 'string' ? reject(new Error(data)) : resolve(data)
    worker.onerror = event => reject(new Error(event.message || 'Could not load the JPEG XL decoder.'))
    worker.addEventListener('messageerror', () => reject(new Error('Could not transfer the decoded JPEG XL image.')))
    worker.postMessage(blob)
    return await promise
  } finally {
    signal.removeEventListener('abort', abort)
    worker.terminate()
  }
}

async function isJxl(blob: Blob) {
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
  if (bytes[0] === 0xFF && bytes[1] === 0x0A) {
    return true
  }
  return [0, 0, 0, 12, 0x4A, 0x58, 0x4C, 0x20, 13, 10, 0x87, 10].every((byte, index) => bytes[index] === byte)
}
