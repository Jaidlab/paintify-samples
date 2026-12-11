import type {CorpusEntry} from '../src/lib/corpus/entries.ts'
import type {SuggestedCandidate, Suggestions} from '../scripts/compareCatalog.ts'

import {expect, spyOn, test} from 'bun:test'
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import sharp from 'sharp'

import {candidatePath, publishComparisonCatalog} from '../scripts/compareCatalog.ts'
import {uploadPngFromJxl} from '../src/lib/corpus/jxlCache.ts'

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-compare-'))
  const raw = Uint8Array.from({length: 6 * 4 * 4}, (_, index) => index % 4 === 3 ? (index * 13) % 256 : (index * 7) % 256)
  const png = await sharp(raw, {raw: {width: 6, height: 4, channels: 4}}).png().toBuffer()
  const imagePath = path.join(root, 'current.png')
  await Bun.write(imagePath, png)
  const entry: CorpusEntry = {id: 'sample', title: 'Current title', imagePath, crop: {ratio: 1, radius: 50, x: 75, y: 75}}
  const suggestions: Suggestions = {
    version: 1,
    auditDate: '2026-12-07',
    focusIds: ['sample'],
    entries: [{
      id: entry.id,
      status: 'recommended',
      summary: 'Historical comparison.',
      confidence: 'high',
      auditedCurrent: {
        width: 6,
        height: 4,
        bytes: png.byteLength,
        format: 'png',
        hasLocalImage: true,
        title: 'Previous title',
        crop: entry.crop,
      },
      sources: [{url: 'https://example.com/source', label: 'Source page'}],
      candidates: [],
    }],
  }
  const options = {
    outdir: path.join(root, 'public'),
    cacheRoot: path.join(root, 'cache'),
    candidatesRoot: path.join(root, 'candidates'),
    builtAt: '2026-12-08T00:00:00.000Z',
  }
  return {root, png, entry, suggestions, options}
}

const candidate = (patch: Partial<SuggestedCandidate> = {}): SuggestedCandidate => ({
  id: 'candidate-1',
  label: 'Original image',
  asset: 'sample/candidate-1.jpg',
  sourceUrl: 'https://example.com/original.jpg',
  pageUrl: 'https://example.com/source',
  match: 'Exact scene',
  provenance: 'Original source',
  notes: '',
  isVector: false,
  isVideo: false,
  ...patch,
})

const interceptFetch = (handler: (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>) => spyOn(globalThis, 'fetch').mockImplementation(Object.assign(handler, {preconnect: globalThis.fetch.preconnect}))

const assetFile = (outdir: string, url: string) => path.join(outdir, ...url.replace(/^\.\//, '').split('/').map(decodeURIComponent))

test('publishes JXL views and downloads with exact alpha crops, oriented photos and rendered vectors', async () => {
  const context = await fixture()
  const {root, entry, png, suggestions, options} = context
  const fetchMock = interceptFetch(() => { throw new Error('Unexpected image request') })
  try {
    const jpeg = await sharp({create: {width: 12, height: 8, channels: 3, background: '#4488cc'}})
      .withMetadata({orientation: 6}).jpeg({quality: 95}).toBuffer()
    await Bun.write(path.join(options.candidatesRoot, 'sample/candidate-1.jpg'), jpeg)
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><rect width="800" height="600" fill="red"/></svg>'
    await Bun.write(path.join(options.candidatesRoot, 'sample/candidate-2.svg'), svg)
    suggestions.entries[0].candidates.push(candidate(), candidate({
      id: 'candidate-2', asset: 'sample/candidate-2.svg', isVector: true, sourceUrl: undefined,
    }))
    const added = {...entry, id: 'added', title: 'New entry', crop: undefined}
    const catalog = await publishComparisonCatalog([entry, added], suggestions, options)
    expect(catalog.entries).toHaveLength(2)
    expect(catalog.focusIds).toEqual(['sample'])
    expect(catalog.builtAt).toBe(options.builtAt)
    const [item, newItem] = catalog.entries
    expect(item.status).toBe('recommended')
    expect(item.changedSinceAudit).toEqual(['Title changed since the audit.'])
    expect(item.current.format).toBe('png')
    expect(item.current.bytes).toBe(png.byteLength)
    expect(item.current.downloadUrl).toBe(item.current.url)
    const display = await uploadPngFromJxl(await readFile(assetFile(options.outdir, item.current.url)))
    expect(await sharp(display).raw().toBuffer()).toEqual(await sharp(png).raw().toBuffer())
    expect((await sharp(display).metadata()).hasAlpha).toBe(true)
    expect(item.current.crop).toMatchObject({width: 2, height: 2, x: 4, y: 2})
    const cropped = await uploadPngFromJxl(await readFile(assetFile(options.outdir, item.current.crop!.url)))
    expect(await sharp(cropped).raw().toBuffer()).toEqual(await sharp(png).extract({left: 4, top: 2, width: 2, height: 2}).raw().toBuffer())
    const [photo, vector] = item.candidates
    expect([photo.width, photo.height, photo.format, photo.bytes]).toEqual([8, 12, 'jpeg', jpeg.byteLength])
    expect(photo.downloadUrl).toBe(photo.url)
    expect(await sharp(await uploadPngFromJxl(await readFile(assetFile(options.outdir, photo.url)))).raw().toBuffer())
      .toEqual(await sharp(jpeg).autoOrient().raw().toBuffer())
    expect([vector.width, vector.height, vector.format, vector.isVector]).toEqual([4096, 3072, 'svg', true])
    expect(vector.url).toBe(vector.downloadUrl)
    expect(await readFile(path.join(options.candidatesRoot, 'sample/candidate-2.svg'), 'utf8')).toBe(svg)
    expect(newItem.status).toBe('not_audited')
    expect(newItem.candidates).toEqual([])
    for (const asset of [item.current, ...item.candidates, newItem.current]) {
      for (const url of [asset.url, asset.thumbnail, asset.downloadUrl]) {
        expect(url.startsWith('./assets/')).toBe(true)
        expect(url).toEndWith('.jxl')
        expect((await readFile(assetFile(options.outdir, url))).byteLength).toBeGreaterThan(0)
      }
    }
    expect(JSON.stringify(catalog)).not.toContain(root.replaceAll('\\', '\\\\'))
    expect(fetchMock).not.toHaveBeenCalled()
  } finally {
    fetchMock.mockRestore()
    await rm(root, {recursive: true, force: true})
  }
}, 30_000)

test('recovers a missing direct raster once, validates it and reuses the unchanged candidate cache', async () => {
  const {root, entry, png, suggestions, options} = await fixture()
  const fetchMock = interceptFetch(async () => new Response(png, {headers: {'Content-Type': 'image/png'}}))
  try {
    suggestions.entries[0].candidates.push(candidate({asset: 'sample/candidate-1.png', sourceUrl: 'https://example.com/original.png'}))
    const first = await publishComparisonCatalog([entry], suggestions, options)
    const second = await publishComparisonCatalog([entry], suggestions, options)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(new Uint8Array(await readFile(path.join(options.candidatesRoot, 'sample/candidate-1.png')))).toEqual(new Uint8Array(png))
    expect(second.entries[0].candidates).toEqual(first.entries[0].candidates)
  } finally {
    fetchMock.mockRestore()
    await rm(root, {recursive: true, force: true})
  }
})

test.each(['video', 'vector'] as const)('missing staged %s fails with a restoration instruction instead of downloading a webpage', async kind => {
  const {root, entry, suggestions, options} = await fixture()
  const fetchMock = interceptFetch(() => { throw new Error('Unexpected download') })
  try {
    suggestions.entries[0].candidates.push(candidate({isVideo: kind === 'video', isVector: kind === 'vector'}))
    await expect(publishComparisonCatalog([entry], suggestions, options)).rejects.toThrow('Restore sample/candidate-1.jpg under --candidates')
    expect(fetchMock).not.toHaveBeenCalled()
  } finally {
    fetchMock.mockRestore()
    await rm(root, {recursive: true, force: true})
  }
})

test('flags changed current sources and does not present historical recommendations as current verification', async () => {
  const {root, entry, png, suggestions, options} = await fixture()
  try {
    suggestions.entries[0].auditedCurrent.width = 3
    suggestions.entries[0].auditedCurrent.bytes = 1
    suggestions.entries[0].candidates.push(candidate({asset: 'sample/candidate-1.png'}))
    await Bun.write(path.join(options.candidatesRoot, 'sample/candidate-1.png'), png)
    const catalog = await publishComparisonCatalog([entry], suggestions, options)
    expect(catalog.entries[0].status).toBe('review')
    expect(catalog.entries[0].summary).toContain('current source changed')
    expect(catalog.entries[0].changedSinceAudit).toContain('Source dimensions changed from 3 × 4 to 6 × 4.')
    expect(catalog.entries[0].changedSinceAudit).toContain('Original byte count changed since the audit.')
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})

test('rejects candidate path escapes and SVGs that would load external resources', async () => {
  const {root, entry, suggestions, options} = await fixture()
  try {
    expect(() => candidatePath(options.candidatesRoot, '../private.txt')).toThrow('inside --candidates')
    expect(() => candidatePath(options.candidatesRoot, 'C:/private.txt')).toThrow('must be relative')
    suggestions.entries[0].candidates.push(candidate({asset: 'sample/candidate-1.svg', isVector: true}))
    await Bun.write(path.join(options.candidatesRoot, 'sample/candidate-1.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><image href="https://example.com/tracking.png"/></svg>')
    await expect(publishComparisonCatalog([entry], suggestions, options)).rejects.toThrow('external resource')
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})
