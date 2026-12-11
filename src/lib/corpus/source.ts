import type {CorpusEntry} from './entries.ts'

import {createHash} from 'node:crypto'
import path from 'node:path'
import sharp from 'sharp'

import {readCache, writeCache} from './cache.ts'
import {corpusSvgEdge, validateCorpusSvg} from './svg.ts'

const jxlSignature = Buffer.from([0, 0, 0, 12, 0x4A, 0x58, 0x4C, 0x20, 13, 10, 0x87, 10])
const rasterFormats = new Set(['jpeg', 'png', 'webp', 'gif', 'tiff', 'heif', 'avif', 'jxl', 'jp2', 'j2k'])
export const isJxl = (bytes: Uint8Array) => bytes[0] === 0xff && bytes[1] === 0x0a || jxlSignature.every((byte, i) => bytes[i] === byte)

const hasXmlPrefix = (bytes: Buffer) => {
  let offset = bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])) ? 3 : 0
  while ([9, 10, 13, 32].includes(bytes[offset])) offset++
  return bytes[offset] === 60
}

export async function decodeCorpusSource(bytes: Buffer) {
  if (isJxl(bytes)) {
    const decoder = Bun.which('djxl')
    if (!decoder) throw new Error('djxl is required to decode corpus JPEG XL images. Install it and add it to PATH.')
    const png = await Bun.$`${decoder} - - --output_format PNG < ${bytes}`.quiet().arrayBuffer()
    // djxl already applies JPEG XL orientation.
    return sharp(png)
  }
  // Validate XML before handing it to the SVG loader, including entity declarations.
  if (hasXmlPrefix(bytes)) validateCorpusSvg(bytes)
  const image = sharp(bytes)
  const metadata = await image.metadata()
  if (metadata.format === 'svg') {
    validateCorpusSvg(bytes)
    if (!metadata.width || !metadata.height) throw new Error('SVG has no measurable viewport')
    // Sharp reloads SVG at the requested vector scale before resizing. Materialize
    // once so downstream metadata and crop coordinates describe the raster pixels.
    const png = await image.resize({width: corpusSvgEdge, height: corpusSvgEdge, fit: 'inside'}).png().toBuffer()
    return sharp(png)
  }
  if (!metadata.format || !rasterFormats.has(metadata.format)) throw new Error('Unsupported source image format: ' + metadata.format)
  // Match the orientation seen in the browser, including EXIF-rotated JPEGs.
  return image.autoOrient()
}

async function validCachedSource(bytes: Buffer) {
  if (isJxl(bytes)) return true
  if (hasXmlPrefix(bytes)) {
    try {
      validateCorpusSvg(bytes)
    } catch {
      return false
    }
  }
  const metadata = await sharp(bytes).metadata().catch(() => undefined)
  if (metadata?.format === 'svg') {
    try {
      validateCorpusSvg(bytes)
      return Boolean(metadata.width && metadata.height)
    } catch {
      return false
    }
  }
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
