import type {CorpusEntry} from './entries.ts'

import {createHash} from 'node:crypto'
import path from 'node:path'
import sharp from 'sharp'

import {defaultPreset, rectangle} from '../crop/geometry.ts'
import {parsePreset} from '../crop/presets.ts'
import {readCache, writeCache} from './cache.ts'
import {decodeCorpusSource, readCorpusSource} from './source.ts'

export type PreparedCorpusInput = {
  bytes: Uint8Array
  mediaType: 'image/png'
  cachePath: string
  cacheHit: boolean
  width: number
  height: number
}

// Bump this when the decoding or pixel-crop algorithm changes.
const cacheVersion = 'paintify-corpus-png-v2'

async function readCached(file: string) {
  const bytes = await readCache(file)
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
  const cachePath = path.join(dir, hash + '.png')
  const cached = await readCached(cachePath)
  if (cached) return {...cached, mediaType: 'image/png', cachePath, cacheHit: true}
  const image = await decodeCorpusSource(source)
  const metadata = await image.metadata()
  const {width, height} = metadata.autoOrient ?? metadata
  if (!width || !height) throw new Error('Could not determine image dimensions for corpus entry ' + entry.id)
  const box = rectangle({width, height}, crop)
  if (!box.width || !box.height) throw new Error('Crop produces an empty image for corpus entry ' + entry.id)
  const bytes = await image.extract({left: box.x, top: box.y, width: box.width, height: box.height}).png().toBuffer()
  await writeCache(cachePath, bytes)
  return {bytes, mediaType: 'image/png', cachePath, cacheHit: false, width: box.width, height: box.height}
}
