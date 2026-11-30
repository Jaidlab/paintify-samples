import decode, {init} from '@jsquash/jxl/decode.js'

globalThis.onmessage = async ({data}: MessageEvent<Blob>) => {
  try {
    await init({locateFile: () => new URL('jxl_dec.wasm', import.meta.url).href})
    const image = await createImageBitmap(await decode(await data.arrayBuffer()))
    self.postMessage(image, {transfer: [image]})
  } catch (error) {
    self.postMessage(`Could not decode JPEG XL: ${error instanceof Error ? error.message : error}`)
  }
}
