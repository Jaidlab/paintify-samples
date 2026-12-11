import type {CorpusEntry} from './entries.ts'

import {createHash} from 'node:crypto'
import path from 'node:path'
import sharp from 'sharp'

import {cropProblem, defaultPreset, edgePadding, maxRadius, rectangle} from '../crop/geometry.ts'
import {parsePreset} from '../crop/presets.ts'
import {cachePngAsJxl, readCachedPng} from './jxlCache.ts'
import {decodeCorpusSource, readCorpusSource} from './source.ts'

export type PreparedCorpusInput = {
  /** Provider-compatible PNG payload, not the bytes of cachePath (a lossless JXL). */
  bytes: Uint8Array
  mediaType: 'image/png'
  cachePath: string
  cacheHit: boolean
  width: number
  height: number
}

// Bump this when the decoding or pixel-crop algorithm changes.
const cacheVersion = 'paintify-corpus-jxl-v2'

async function readCached(file: string) {
  const bytes = await readCachedPng(file)
  if (!bytes) return
  const metadata = await sharp(bytes).metadata().catch(() => undefined)
  if (metadata?.format !== 'png' || !metadata.width || !metadata.height) return
  return {bytes, width: metadata.width, height: metadata.height}
}

/** Decode once per source/crop combination, using exactly the crop desk's rectangle. */
export async function prepareCorpusInput(entry: CorpusEntry, cacheRoot: string): Promise<PreparedCorpusInput> {
  const source = await readCorpusSource(entry, cacheRoot)
  const crop = parsePreset(entry.crop ?? defaultPreset())
  const hash = createHash('sha256').update(cacheVersion).update('\0').update(JSON.stringify(crop)).update('\0').update(source).digest('hex')
  const dir = path.join(cacheRoot, entry.id)
  const cachePath = path.join(dir, hash + '.jxl')
  const cached = await readCached(cachePath)
  if (cached) return {...cached, mediaType: 'image/png', cachePath, cacheHit: true}
  const image = await decodeCorpusSource(source)
  const metadata = await image.metadata()
  const {width, height} = metadata.autoOrient ?? metadata
  if (!width || !height) throw new Error('Could not determine image dimensions for corpus entry ' + entry.id)
  const box = rectangle({width, height}, crop)
  const problem = cropProblem({width, height}, box)
  if (problem === 'empty') throw new Error('Crop produces an empty image for corpus entry ' + entry.id)
  if (problem === 'oversized') throw new Error(`Crop of ${box.width} × ${box.height} pixels exceeds ${maxRadius}% of the long edge for corpus entry ${entry.id}`)
  // A crop past the image bounds repeats the nearest edge pixels, alpha included.
  const {region, left, right, top, bottom} = edgePadding({width, height}, box)
  image.extract({left: region.x, top: region.y, width: region.width, height: region.height})
  if (left || right || top || bottom) image.extend({left, right, top, bottom, extendWith: 'copy'})
  const png = await image.png().toBuffer()
  const bytes = await cachePngAsJxl(cachePath, png)
  return {bytes, mediaType: 'image/png', cachePath, cacheHit: false, width: box.width, height: box.height}
}
