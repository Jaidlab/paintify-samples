import type {CorpusEntry} from '../src/lib/corpus/entries.ts'
import type {Sample} from '../src/lib/crop/entries.ts'

import {copyFile, mkdir, writeFile} from 'node:fs/promises'
import path from 'node:path'

import {readCorpusEntries} from '../src/lib/corpus/entries.ts'
import {prepareCorpusInput} from '../src/lib/corpus/prepare.ts'
import {hasPreferredRatio} from '../src/lib/crop/aspects.ts'
import {rectangle} from '../src/lib/crop/geometry.ts'

function toSample({id, title, crop, imagePath}: CorpusEntry): Sample {
  const filename = id + (imagePath && path.extname(imagePath).toLowerCase() === '.jxl' ? '.jxl' : '.png')
  return {
    key: 'corpus/' + id,
    filename,
    ...(title ? {title} : {}),
    ...(crop ? {crop} : {}),
    url: './samples/corpus/' + encodeURIComponent(filename),
  }
}

/** Listing the corpus never needs to download a source image. */
export async function readCorpusCatalog(dir: string): Promise<Array<Sample>> {
  return (await readCorpusEntries(dir)).map(toSample)
}

/** The static crop desk needs the full originals, not the generation crops. */
export async function publishCorpusCatalog(dir: string, target: string, cacheRoot: string): Promise<Array<Sample>> {
  const entries = await readCorpusEntries(dir)
  await mkdir(target, {recursive: true})
  const samples: Array<Sample> = []
  for (const entry of entries) {
    const sample = toSample(entry)
    const destination = path.join(target, sample.filename)
    const original = await prepareCorpusInput({...entry, crop: undefined}, cacheRoot)
    if (entry.imagePath && path.extname(entry.imagePath).toLowerCase() === '.jxl') await copyFile(entry.imagePath, destination)
    else await writeFile(destination, original.bytes)

    if (entry.crop) {
      const box = rectangle(original, entry.crop)
      sample.cropValid = box.width > 0 && box.height > 0
    } else {
      sample.cropValid = hasPreferredRatio(original)
    }
    samples.push(sample)
  }
  return samples
}
