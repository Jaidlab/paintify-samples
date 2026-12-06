import type {Sample} from '../src/lib/crop/entries.ts'

import {readCorpusEntries} from '../src/lib/corpus/entries.ts'

export async function readCorpusCatalog(dir: string): Promise<Array<Sample>> {
  return (await readCorpusEntries(dir)).map(({id, title, crop}) => {
    const filename = id + '.jxl'
    return {
      key: 'corpus/' + id,
      filename,
      ...(title ? {title} : {}),
      ...(crop ? {crop} : {}),
      url: './samples/corpus/' + encodeURIComponent(filename),
    }
  })
}
