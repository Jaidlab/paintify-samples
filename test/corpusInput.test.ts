import {expect, test} from 'bun:test'
import {mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import sharp from 'sharp'

import {prepareCorpusInput} from '#src/lib/corpus/prepare.ts'
import {readCorpusEntries} from '#src/lib/corpus/entries.ts'
import {parsePreset} from '#src/lib/crop/presets.ts'
import {rectangle} from '#src/lib/crop/geometry.ts'
import {padEdges} from './padEdges.ts'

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
    const entry = {id: 'sample', imagePath: source, crop: parsePreset({ratio: 1, radius: 50, x: 75, y: 75})}
    const first = await prepareCorpusInput(entry, cache)
    expect(first.cacheHit).toBe(false)
    expect(first.mediaType).toBe('image/png')
    expect([first.width, first.height]).toEqual([4, 4])
    const decoded = await Bun.$`djxl - - --output_format PNG < ${original}`.quiet().arrayBuffer()
    const box = rectangle({width: 12, height: 8}, entry.crop)
    expect(box).toEqual({width: 4, height: 4, x: 7, y: 4})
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
    await expect(prepareCorpusInput({...entry, crop: parsePreset({radius: 0})}, cache)).rejects.toThrow('empty image')
    await expect(prepareCorpusInput({...entry, crop: parsePreset({ratio: 1e-6})}, cache)).rejects.toThrow('exceeds 400% of the long edge')
  } finally {
    await rm(root, {recursive: true, force: true})
  }
}, 30_000)

test('fills crop overflow with repeated edge pixels like NumPy’s edge mode, alpha included', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-padding-'))
  try {
    const image = {width: 5, height: 3, channels: 4 as const}
    const raw = Uint8Array.from({length: 5 * 3 * 4}, (_, index) => (index * 37 + 11) % 256)
    const source = path.join(root, 'image.png')
    await writeFile(source, await sharp(raw, {raw: image}).png().toBuffer())
    const cache = path.join(root, 'cache')
    const crops = [
      {ratio: 1, radius: 100, x: 0, y: 50}, // past the left edge
      {ratio: 16 / 9, radius: 200, x: 30, y: 50}, // past every edge
      {ratio: 1, radius: 40, x: 100, y: 100}, // entirely beyond the corner
    ]
    for (const options of crops) {
      const crop = parsePreset(options)
      const box = rectangle(image, crop)
      const prepared = await prepareCorpusInput({id: 'padded', imagePath: source, crop}, cache)
      expect([prepared.width, prepared.height]).toEqual([box.width, box.height])
      const output = await sharp(prepared.bytes).ensureAlpha().raw().toBuffer()
      expect(output).toEqual(padEdges(raw, image, box))
    }
    expect(crops.map(crop => rectangle(image, parsePreset(crop)))).toEqual([
      {width: 3, height: 3, x: -1, y: 0},
      {width: 11, height: 6, x: -4, y: -1},
      {width: 1, height: 1, x: 5, y: 3},
    ])
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})

test('rejects invalid metadata crops with the entry ID', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-invalid-crop-'))
  try {
    const dir = path.join(root, 'bad')
    await Bun.write(path.join(dir, 'image.jxl'), '')
    await Bun.write(path.join(dir, 'meta.ts'), 'export default {crop: {ratio: -1}}')
    await expect(readCorpusEntries(root)).rejects.toThrow('Invalid crop for corpus entry bad')
    // An unmigrated crop would silently mean a different framing, so it fails with the reason attached.
    const legacy = path.join(root, 'legacy', 'old')
    await Bun.write(path.join(legacy, 'image.jxl'), '')
    await Bun.write(path.join(legacy, 'meta.ts'), 'export default {crop: {ratio: 1, size: 54, x: 81}}')
    const error: Error = await readCorpusEntries(path.dirname(legacy)).catch(error => error)
    expect(error.message).toBe('Invalid crop for corpus entry old')
    expect((error.cause as Error).message).toContain('former crop rules')
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})
