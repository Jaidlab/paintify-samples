import {expect, test} from 'bun:test'
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'

import {readCorpusCatalog} from '../scripts/cropCatalog.ts'

test('publishes only immediate structured corpus entries with unique ID-based filenames', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-corpus-'))
  try {
    const corpus = path.join(root, 'corpus')
    for (const name of ['corpus/z', 'corpus/a b', 'corpus/incomplete', 'corpus/deep/nested', 'corpus_legacy/legacy', 'input/old']) {
      const dir = path.join(root, name)
      await mkdir(dir, {recursive: true})
      await writeFile(path.join(dir, 'image.jxl'), '')
      if (!name.endsWith('incomplete')) await writeFile(path.join(dir, 'meta.ts'), 'export default {}')
    }
    await writeFile(path.join(corpus, 'flat.jxl'), '')
    expect(await readCorpusCatalog(corpus)).toEqual([
      {key: 'corpus/a b', filename: 'a b.jxl', url: './samples/corpus/a%20b.jxl'},
      {key: 'corpus/z', filename: 'z.jxl', url: './samples/corpus/z.jxl'},
    ])
    expect(await readCorpusCatalog(path.join(root, 'missing'))).toEqual([])
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})
