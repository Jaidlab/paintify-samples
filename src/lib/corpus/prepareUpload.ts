import type {CorpusEntry} from './entries.ts'
import type {PreparedCorpusInput} from './prepare.ts'

import {createHash} from 'node:crypto'
import path from 'node:path'
import sharp from 'sharp'

import {cachePngAsJxl, readCachedPng} from './jxlCache.ts'
import {prepareCorpusInput} from './prepare.ts'

type ImageInput = {bytes: Uint8Array; mediaType: string}

// Separate from the crop cache: changing upload preparation never changes the originals or previews.
const cacheVersion = 'paintify-upload-white-jxl-v1'
export const uploadBackground = '#FFFFFF'

async function readOpaqueCache(file: string, width: number, height: number) {
  const bytes = await readCachedPng(file)
  if (!bytes) return
  const metadata = await sharp(bytes).metadata().catch(() => undefined)
  if (metadata?.format !== 'png' || metadata.hasAlpha !== false || metadata.width !== width || metadata.height !== height) return
  return bytes
}

/** Preserve opaque inputs byte-for-byte; cache a white-composited JXL when the upload needs flattening. */
export async function prepareUploadInput<T extends ImageInput>(input: T, cacheDir: string): Promise<T | PreparedCorpusInput> {
  const image = sharp(input.bytes)
  const metadata = await image.metadata()
  if (!metadata.hasAlpha) return input
  const {width, height} = metadata.autoOrient ?? metadata
  if (!width || !height) throw new Error('Could not determine upload image dimensions')
  const hash = createHash('sha256').update(cacheVersion).update('\0').update(uploadBackground).update('\0').update(input.bytes).digest('hex')
  const cachePath = path.join(cacheDir, hash + '.jxl')
  const cached = await readOpaqueCache(cachePath, width, height)
  if (cached) return {bytes: cached, mediaType: 'image/png', cachePath, cacheHit: true, width, height}
  const png = await image.autoOrient().flatten({background: uploadBackground}).png().toBuffer()
  const bytes = await cachePngAsJxl(cachePath, png)
  const output = await sharp(bytes).metadata()
  if (output.hasAlpha !== false || output.width !== width || output.height !== height) {
    throw new Error('Upload preparation did not produce an opaque image with the expected dimensions')
  }
  return {bytes, mediaType: 'image/png', cachePath, cacheHit: false, width, height}
}

/** Apply the saved crop first, then prepare the opaque upload. The transparent crop remains cached. */
export async function prepareCorpusUploadInput(entry: CorpusEntry, cacheRoot: string): Promise<PreparedCorpusInput> {
  const cropped = await prepareCorpusInput(entry, cacheRoot)
  return prepareUploadInput(cropped, path.join(cacheRoot, entry.id, 'upload'))
}
