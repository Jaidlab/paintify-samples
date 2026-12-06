import type {Sample} from '../src/lib/crop/entries.ts'

import {readdir} from 'node:fs/promises'
import path from 'node:path'
import {pathToFileURL} from 'node:url'

/** Only complete, immediate entries in the structured corpus are published. */
export async function readCorpusCatalog(dir: string): Promise<Array<Sample>> {
  const entries = await readdir(dir, {withFileTypes: true}).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const samples: Array<Sample> = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const id = entry.name
    const files = await readdir(path.join(dir, id), {withFileTypes: true})
    const names = new Set(files.filter(file => file.isFile()).map(file => file.name))
    if (!names.has('image.jxl') || !names.has('meta.ts')) continue
    const {default: meta} = await import(pathToFileURL(path.resolve(dir, id, 'meta.ts')).href)
    const title = typeof meta?.title === 'string' ? meta.title.trim() : ''
    const filename = id + '.jxl'
    samples.push({
      key: 'corpus/' + id,
      filename,
      ...(title ? {title} : {}),
      url: './samples/corpus/' + encodeURIComponent(filename),
    })
  }
  return samples.sort((a, b) => a.key.localeCompare(b.key, 'en'))
}
