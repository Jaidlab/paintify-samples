import sharp from 'sharp'

import {encodeLosslessPng} from '../../encodeJxl.ts'
import {readCache, writeCache} from './cache.ts'

/** The stored image is JXL. Produce the same canonical PNG for provider requests on both cache hits and misses. */
export async function uploadPngFromJxl(jxl: Uint8Array) {
  const png = await Bun.$`djxl - - --output_format png --num_threads=2 < ${jxl}`.quiet().arrayBuffer()
  return sharp(png).png().toBuffer()
}

export async function readCachedPng(file: string) {
  const jxl = await readCache(file)
  return jxl && uploadPngFromJxl(jxl).catch(() => undefined)
}

export async function cachePngAsJxl(file: string, png: Uint8Array) {
  const jxl = await encodeLosslessPng(png)
  const wireBytes = await uploadPngFromJxl(jxl)
  await writeCache(file, jxl)
  return wireBytes
}
