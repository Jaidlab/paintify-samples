import {expect, test} from 'bun:test'
import {mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import sharp from 'sharp'

import {prepareCorpusInput} from '#src/lib/corpus/prepare.ts'
import {prepareCorpusUploadInput, prepareUploadInput} from '#src/lib/corpus/prepareUpload.ts'
import {parsePreset} from '#src/lib/crop/presets.ts'
import {uploadPngFromJxl} from '#src/lib/corpus/jxlCache.ts'

test('composites transparent and partially transparent pixels onto pure white and caches without alpha', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-upload-'))
  try {
    const raw = Buffer.from([255, 0, 0, 0, 0, 0, 0, 128, 12, 34, 56, 255])
    const png = await sharp(raw, {raw: {width: 3, height: 1, channels: 4}}).png().toBuffer()
    const input = {bytes: png, mediaType: 'image/png'}
    const first = await prepareUploadInput(input, root)
    if (!('cachePath' in first)) throw new Error('Expected flattened cache')
    expect(first.cacheHit).toBe(false)
    expect(first.mediaType).toBe('image/png')
    expect([first.width, first.height]).toEqual([3, 1])
    expect((await sharp(first.bytes).metadata()).hasAlpha).toBe(false)
    expect([...await sharp(first.bytes).raw().toBuffer()]).toEqual([255, 255, 255, 127, 127, 127, 12, 34, 56])
    expect(await sharp(input.bytes).raw().toBuffer()).toEqual(raw)
    const before = await stat(first.cachePath)
    const second = await prepareUploadInput(input, root)
    if (!('cachePath' in second)) throw new Error('Expected cached upload')
    expect(second.cacheHit).toBe(true)
    expect(second.cachePath).toBe(first.cachePath)
    expect(Buffer.from(second.bytes)).toEqual(Buffer.from(first.bytes))
    expect((await stat(second.cachePath)).mtimeMs).toBe(before.mtimeMs)
    // An alpha-bearing PNG or one of the wrong dimensions is not a valid upload cache.
    await writeFile(first.cachePath, png)
    const repaired = await prepareUploadInput(input, root)
    if (!('cachePath' in repaired)) throw new Error('Expected repaired upload')
    expect(repaired.cacheHit).toBe(false)
    expect(Buffer.from(repaired.bytes)).toEqual(Buffer.from(first.bytes))
    await writeFile(first.cachePath, 'invalid cache')
    const recovered = await prepareUploadInput(input, root)
    expect(Buffer.from(recovered.bytes)).toEqual(Buffer.from(first.bytes))
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})

test('opaque inputs are preserved byte-for-byte without creating another cache file', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-upload-opaque-'))
  try {
    const bytes = await sharp({create: {width: 5, height: 4, channels: 3, background: '#123456'}}).jpeg().toBuffer()
    const input = {bytes, mediaType: 'image/jpeg'}
    expect(await prepareUploadInput(input, root)).toBe(input)
    const png = await sharp(bytes).png().toBuffer()
    const pngInput = {bytes: png, mediaType: 'image/png'}
    expect(await prepareUploadInput(pngInput, root)).toBe(pngInput)
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})

test('upload preparation uses the saved crop, preserves the transparent crop cache and invalidates on pixel changes', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-upload-crop-'))
  try {
    const source = path.join(root, 'source.png')
    const cache = path.join(root, 'cache')
    const raw = Buffer.from([255, 0, 0, 0, 0, 0, 255, 255, 255, 0, 0, 0, 0, 0, 255, 255])
    const png = await sharp(raw, {raw: {width: 2, height: 2, channels: 4}}).png().toBuffer()
    await writeFile(source, png)
    const entry = {id: 'sample', imagePath: source, crop: parsePreset({ratio: 1 / 2, radius: 50, x: 0})}
    const crop = await prepareCorpusInput(entry, cache)
    const upload = await prepareCorpusUploadInput(entry, cache)
    expect([upload.width, upload.height]).toEqual([1, 2])
    expect(upload.cachePath).not.toBe(crop.cachePath)
    expect((await sharp(crop.bytes).metadata()).hasAlpha).toBe(true)
    expect((await sharp(upload.bytes).metadata()).hasAlpha).toBe(false)
    expect([...await sharp(upload.bytes).raw().toBuffer()]).toEqual([255, 255, 255, 255, 255, 255])
    const again = await prepareCorpusUploadInput(entry, cache)
    expect(again.cacheHit).toBe(true)
    expect(again.cachePath).toBe(upload.cachePath)
    const changed = await prepareCorpusUploadInput({...entry, crop: {...entry.crop, x: 75}}, cache)
    expect(changed.cachePath).not.toBe(upload.cachePath)
    expect([...await sharp(changed.bytes).raw().toBuffer()]).toEqual([0, 0, 255, 0, 0, 255])
    expect((await readFile(source)).equals(png)).toBe(true)
    expect(crop.cachePath).toEndWith('.jxl')
    expect(upload.cachePath).toEndWith('.jxl')
    expect(await uploadPngFromJxl(await readFile(crop.cachePath))).toEqual(Buffer.from(crop.bytes))
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})
