import {expect, test} from 'bun:test'
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'

import {sampleLabel, sampleOptionLabel} from '../src/lib/crop/entries.ts'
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
    await writeFile(path.join(corpus, 'z', 'meta.ts'), "export default {title: '  A sample title  ', crop: {ratio: 1, size: 54, position: 81, y: 100}, source: 'not published'}")
    await writeFile(path.join(corpus, 'a b', 'meta.ts'), "export default {title: '  '}")
    await writeFile(path.join(corpus, 'flat.jxl'), '')
    const samples = await readCorpusCatalog(corpus)
    expect(samples).toEqual([
      {key: 'corpus/a b', filename: 'a b.jxl', url: './samples/corpus/a%20b.jxl'},
      {key: 'corpus/z', filename: 'z.jxl', title: 'A sample title', crop: {ratio: 1, size: 54, x: 81, y: 100}, url: './samples/corpus/z.jxl'},
    ])
    expect(samples.map(sampleLabel)).toEqual(['a b', 'A sample title'])
    expect(samples.map(sampleOptionLabel)).toEqual(['a b', 'A sample title'])
    expect(sampleOptionLabel({...samples[1], cropValid: true})).toBe('✓ A sample title')
    expect(sampleOptionLabel({...samples[0], cropValid: true})).toBe('◇ a b')
    expect(sampleOptionLabel({...samples[0], cropValid: false})).toBe('a b')
    expect(sampleOptionLabel({...samples[1], cropValid: false})).toBe('A sample title')
    expect(sampleLabel({key: 'corpus/untitled', filename: 'untitled.jxl', url: ''})).toBe('untitled')
    expect(await readCorpusCatalog(path.join(root, 'missing'))).toEqual([])
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})
