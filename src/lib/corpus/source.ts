import type {CorpusEntry} from './entries.ts'

import {createHash} from 'node:crypto'
import path from 'node:path'
import sharp from 'sharp'

import {readCache, writeCache} from './cache.ts'

const jxlSignature = Buffer.from([0, 0, 0, 12, 0x4A, 0x58, 0x4C, 0x20, 13, 10, 0x87, 10])
const rasterFormats = new Set(['jpeg', 'png', 'webp', 'gif', 'tiff', 'heif', 'avif', 'jxl', 'jp2', 'j2k'])
const isJxl = (bytes: Buffer) => bytes[0] === 0xff && bytes[1] === 0x0a || bytes.subarray(0, 12).equals(jxlSignature)

export async function decodeCorpusSource(bytes: Buffer) {
  if (isJxl(bytes)) {
    const decoder = Bun.which('djxl')
    if (!decoder) throw new Error('djxl is required to decode corpus JPEG XL images. Install it and add it to PATH.')
    const png = await Bun.$`${decoder} - - --output_format PNG < ${bytes}`.quiet().arrayBuffer()
    // djxl already applies JPEG XL orientation.
    return sharp(png)
  }
  const image = sharp(bytes)
  const metadata = await image.metadata()
  if (!metadata.format || !rasterFormats.has(metadata.format)) throw new Error('Unsupported source image format: ' + metadata.format)
  // Match the orientation seen in the browser, including EXIF-rotated JPEGs.
  return image.autoOrient()
}

async function validCachedSource(bytes: Buffer) {
  if (isJxl(bytes)) return true
  const metadata = await sharp(bytes).metadata().catch(() => undefined)
  return Boolean(metadata?.format && rasterFormats.has(metadata.format) && metadata.width && metadata.height)
}

/** Read the local original if present; otherwise lazily fetch and retain the original response bytes. */
export async function readCorpusSource(entry: CorpusEntry, cacheRoot: string): Promise<Buffer> {
  if (entry.imagePath) {
    const local = await readCache(entry.imagePath)
    if (local) return local
  }
  if (!entry.source) throw new Error('No local image or source URL for corpus entry ' + entry.id)
  let url: URL
  try {
    url = new URL(entry.source)
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Expected HTTP or HTTPS')
  } catch (error) {
    throw new Error('Invalid source URL for corpus entry ' + entry.id, {cause: error})
  }
  const hash = createHash('sha256').update(url.href).digest('hex')
  const file = path.join(cacheRoot, entry.id, 'source', hash + '.bin')
  const cached = await readCache(file)
  if (cached && await validCachedSource(cached)) return cached
  try {
    const response = await fetch(url, {
      headers: {Accept: 'image/*'},
      signal: AbortSignal.timeout(60_000),
    })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    const bytes = Buffer.from(await response.arrayBuffer())
    const image = await decodeCorpusSource(bytes)
    // Fully decode on a cache miss so error pages and truncated images never enter the cache.
    await image.stats()
    await writeCache(file, bytes)
    console.log('  downloaded source: ' + entry.id)
    return bytes
  } catch (error) {
    throw new Error('Could not download source image for corpus entry ' + entry.id + ': ' + (error instanceof Error ? error.message : String(error)), {cause: error})
  }
}
