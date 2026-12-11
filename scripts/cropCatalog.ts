import type {CorpusEntry} from '../src/lib/corpus/entries.ts'
import type {Sample} from '../src/lib/crop/entries.ts'

import {copyFile, mkdir} from 'node:fs/promises'
import path from 'node:path'

import {readCorpusEntries} from '../src/lib/corpus/entries.ts'
import {prepareCorpusInput} from '../src/lib/corpus/prepare.ts'
import {hasPreferredRatio} from '../src/lib/crop/aspects.ts'
import {cropProblem, rectangle} from '../src/lib/crop/geometry.ts'

function toSample({id, title, crop}: CorpusEntry): Sample {
  const filename = id + '.jxl'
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
    else await copyFile(original.cachePath, destination)

    if (entry.crop) {
      sample.cropValid = !cropProblem(original, rectangle(original, entry.crop))
    } else {
      sample.cropValid = hasPreferredRatio(original)
    }
    samples.push(sample)
  }
  return samples
}
