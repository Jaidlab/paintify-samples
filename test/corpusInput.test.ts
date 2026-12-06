import {expect, test} from 'bun:test'
import {mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import sharp from 'sharp'

import {prepareCorpusInput} from '#src/lib/corpus/prepare.ts'
import {readCorpusEntries} from '#src/lib/corpus/entries.ts'
import {parsePreset} from '#src/lib/crop/presets.ts'
import {rectangle} from '#src/lib/crop/geometry.ts'

const codecs = Boolean(Bun.which('cjxl') && Bun.which('djxl'))

async function fixture(seed: number) {
  const raw = Uint8Array.from({length: 12 * 8 * 3}, (_, index) => (index * 7 + seed) % 256)
  const png = await sharp(raw, {raw: {width: 12, height: 8, channels: 3}}).png().toBuffer()
  return new Uint8Array(await Bun.$`cjxl - - --quality 100 --effort 3 < ${png}`.quiet().arrayBuffer())
}

test.skipIf(!codecs)('prepares exact crop pixels once, reuses the cache and invalidates on source or crop changes', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-input-'))
  try {
    const source = path.join(root, 'image.jxl')
    const cache = path.join(root, 'cache')
    const original = await fixture(0)
    await writeFile(source, original)
    const entry = {id: 'sample', imagePath: source, crop: parsePreset({ratio: 1, size: 50, x: 100, y: 100})}
    const first = await prepareCorpusInput(entry, cache)
    expect(first.cacheHit).toBe(false)
    expect(first.mediaType).toBe('image/png')
    expect([first.width, first.height]).toEqual([4, 4])
    const decoded = await Bun.$`djxl - - --output_format PNG < ${original}`.quiet().arrayBuffer()
    const box = rectangle({width: 12, height: 8}, entry.crop)
    const expected = await sharp(decoded).extract({left: box.x, top: box.y, width: box.width, height: box.height}).raw().toBuffer()
    expect(await sharp(first.bytes).raw().toBuffer()).toEqual(expected)
    const before = await stat(first.cachePath)
    const again = await prepareCorpusInput({...entry, title: 'renamed'}, cache)
    expect(again.cacheHit).toBe(true)
    expect(again.cachePath).toBe(first.cachePath)
    expect(Buffer.from(again.bytes)).toEqual(Buffer.from(first.bytes))
    expect((await stat(again.cachePath)).mtimeMs).toBe(before.mtimeMs)
    const changedCrop = await prepareCorpusInput({...entry, crop: {...entry.crop, x: 0}}, cache)
    expect(changedCrop.cacheHit).toBe(false)
    expect(changedCrop.cachePath).not.toBe(first.cachePath)
    expect(await sharp(changedCrop.bytes).raw().toBuffer()).not.toEqual(expected)
    const full = await prepareCorpusInput({id: entry.id, imagePath: source}, cache)
    expect([full.width, full.height]).toEqual([12, 8])
    expect((await prepareCorpusInput({...entry, crop: parsePreset({})}, cache)).cachePath).toBe(full.cachePath)
    expect(new Uint8Array(await readFile(source))).toEqual(original)
    await writeFile(source, await fixture(13))
    const changedSource = await prepareCorpusInput(entry, cache)
    expect(changedSource.cacheHit).toBe(false)
    expect(changedSource.cachePath).not.toBe(first.cachePath)
    await writeFile(changedSource.cachePath, 'invalid cache')
    expect((await prepareCorpusInput(entry, cache)).cacheHit).toBe(false)
    await expect(prepareCorpusInput({...entry, crop: parsePreset({size: 0})}, cache)).rejects.toThrow('empty image')
  } finally {
    await rm(root, {recursive: true, force: true})
  }
}, 30_000)

test('rejects invalid metadata crops with the entry ID', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-invalid-crop-'))
  try {
    const dir = path.join(root, 'bad')
    await Bun.write(path.join(dir, 'image.jxl'), '')
    await Bun.write(path.join(dir, 'meta.ts'), 'export default {crop: {ratio: -1}}')
    await expect(readCorpusEntries(root)).rejects.toThrow('Invalid crop for corpus entry bad')
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})
