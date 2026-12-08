import type {CropPreset} from '../crop/geometry.ts'

import {readdir} from 'node:fs/promises'
import path from 'node:path'
import {pathToFileURL} from 'node:url'

import {parsePreset} from '../crop/presets.ts'

export type CorpusEntry = {
  id: string
  imagePath?: string
  source?: string
  title?: string
  crop?: CropPreset
}

/** Read the metadata once for both the crop desk and the generator. */
export async function readCorpusEntries(dir: string): Promise<Array<CorpusEntry>> {
  const entries = await readdir(dir, {withFileTypes: true}).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const corpus: Array<CorpusEntry> = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const id = entry.name
    const folder = path.resolve(dir, id)
    const files = await readdir(folder, {withFileTypes: true})
    const names = new Set(files.filter(file => file.isFile()).map(file => file.name))
    if (!names.has('meta.ts')) continue
    const {default: meta} = await import(pathToFileURL(path.join(folder, 'meta.ts')).href)
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new Error('Expected a metadata object for corpus entry ' + id)
    // Keep existing local JPEG XL precedence; SVG is the next local master format.
    const imageName = ['image.jxl', 'image.svg'].find(name => names.has(name))
    const imagePath = imageName ? path.join(folder, imageName) : undefined
    const source = typeof meta.source === 'string' ? meta.source.trim() : ''
    if (!imagePath && !source) continue
    const title = typeof meta.title === 'string' ? meta.title.trim() : ''
    let crop: CropPreset | undefined
    if (meta.crop !== undefined) {
      try {
        crop = parsePreset(meta.crop)
      } catch (error) {
        throw new Error('Invalid crop for corpus entry ' + id, {cause: error})
      }
    }
    corpus.push({
      id,
      ...(imagePath ? {imagePath} : {}),
      ...(source ? {source} : {}),
      ...(title ? {title} : {}),
      ...(crop ? {crop} : {}),
    })
  }
  return corpus.sort((a, b) => a.id.localeCompare(b.id, 'en'))
}
