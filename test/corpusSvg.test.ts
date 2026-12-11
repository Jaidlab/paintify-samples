import type {CorpusEntry} from '../src/lib/corpus/entries.ts'

import {expect, test} from 'bun:test'
import {createHash} from 'node:crypto'
import {mkdtemp, readFile, readdir, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import sharp from 'sharp'

import {publishComparisonCatalog} from '../scripts/compareCatalog.ts'
import {publishCorpusCatalog, readCorpusCatalog} from '../scripts/cropCatalog.ts'
import {readCorpusEntries} from '../src/lib/corpus/entries.ts'
import {prepareCorpusInput} from '../src/lib/corpus/prepare.ts'
import {uploadPngFromJxl} from '../src/lib/corpus/jxlCache.ts'
import {prepareCorpusUploadInput} from '../src/lib/corpus/prepareUpload.ts'
import {decodeCorpusSource, readCorpusSource} from '../src/lib/corpus/source.ts'
import {validateCorpusSvg} from '../src/lib/corpus/svg.ts'

const vector = Buffer.from([
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<!-- The complete viewport includes intentionally transparent space. -->',
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0',
  '800 600">',
  '<defs><linearGradient id="red"><stop stop-color="#ff0000"/><stop offset="1" stop-color="#ff0000"/></linearGradient></defs>',
  '<rect width="400" height="300" fill="url(#red)"/>',
  '<rect x="400" width="400" height="300" fill="#0000ff"/>',
  '</svg>',
].join('\n'))

const assetFile = (outdir: string, url: string) => path.join(outdir, ...url.replace(/^\.\//, '').split('/').map(decodeURIComponent))

test('discovers SVG masters after local JXL and before a source URL without fetching', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-svg-discovery-'))
  try {
    for (const id of ['both', 'vector', 'remote']) {
      await Bun.write(path.join(root, id, 'meta.ts'), 'export default {source: "https://example.invalid/original.png"}')
    }
    await Bun.write(path.join(root, 'both', 'image.jxl'), 'local JPEG XL takes precedence')
    await Bun.write(path.join(root, 'both', 'image.svg'), vector)
    await Bun.write(path.join(root, 'vector', 'image.svg'), vector)
    const entries = await readCorpusEntries(root)
    expect(entries.map(entry => [entry.id, entry.imagePath && path.basename(entry.imagePath)])).toEqual([
      ['both', 'image.jxl'], ['remote', undefined], ['vector', 'image.svg'],
    ])
    expect(await readCorpusSource(entries.find(entry => entry.id === 'vector')!, path.join(root, 'cache'))).toEqual(vector)
    expect((await readCorpusCatalog(root)).map(sample => sample.filename)).toEqual(['both.jxl', 'remote.jxl', 'vector.jxl'])
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})

test('renders SVG at 4096 pixels, preserves alpha and crop coordinates and publishes lossless JXL without modifying the vector master', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-svg-pipeline-'))
  try {
    const corpus = path.join(root, 'corpus')
    const cache = path.join(root, 'cache')
    const cropTarget = path.join(root, 'crop-public')
    const compareTarget = path.join(root, 'compare-public')
    const folder = path.join(corpus, 'pelican')
    await Bun.write(path.join(folder, 'image.svg'), vector)
    await Bun.write(path.join(folder, 'meta.ts'), 'export default {title: "Vector pelican", crop: {ratio: 1, radius: 50, x: 81.25, y: 75}}')
    const [entry] = await readCorpusEntries(corpus)
    const full = await prepareCorpusInput({...entry, crop: undefined}, cache)
    expect([full.width, full.height, full.mediaType]).toEqual([4096, 3072, 'image/png'])
    expect(full.cacheHit).toBe(false)
    expect((await sharp(full.bytes).metadata()).hasAlpha).toBe(true)
    const pixel = (left: number, top: number) => sharp(full.bytes).extract({left, top, width: 1, height: 1}).raw().toBuffer()
    expect([...await pixel(100, 100)]).toEqual([255, 0, 0, 255])
    expect([...await pixel(3000, 100)]).toEqual([0, 0, 255, 255])
    expect([...await pixel(3000, 2000)]).toEqual([0, 0, 0, 0])
    const cropped = await prepareCorpusInput(entry, cache)
    expect([cropped.width, cropped.height]).toEqual([1536, 1536])
    expect(await sharp(cropped.bytes).raw().toBuffer()).toEqual(
      await sharp(full.bytes).extract({left: 2560, top: 1536, width: 1536, height: 1536}).raw().toBuffer(),
    )
    expect((await prepareCorpusInput(entry, cache)).cacheHit).toBe(true)
    // Upload/Muse fallbacks continue through the shared crop and white-alpha pipeline.
    const upload = await prepareCorpusUploadInput(entry, cache)
    expect([upload.width, upload.height]).toEqual([1536, 1536])
    expect((await sharp(upload.bytes).metadata()).hasAlpha).toBe(false)
    expect([...await sharp(upload.bytes).extract({left: 0, top: 0, width: 1, height: 1}).raw().toBuffer()]).toEqual([255, 255, 255])

    const [sample] = await publishCorpusCatalog(corpus, cropTarget, cache)
    expect(sample.filename).toBe('pelican.jxl')
    expect(sample.cropValid).toBe(true)
    expect(await uploadPngFromJxl(await readFile(path.join(cropTarget, sample.filename)))).toEqual(Buffer.from(full.bytes))
    expect(await readdir(folder)).toEqual(['image.svg', 'meta.ts'])

    const catalog = await publishComparisonCatalog([entry], {version: 1, auditDate: '2026-12-07', entries: []}, {
      outdir: compareTarget, cacheRoot: cache, candidatesRoot: path.join(root, 'candidates'),
    })
    const {current} = catalog.entries[0]
    expect([current.format, current.width, current.height]).toEqual(['svg', 4096, 3072])
    expect(current.url).toEndWith('.jxl')
    expect(current.downloadUrl).toBe(current.url)
    expect(current.crop).toMatchObject({width: 1536, height: 1536, x: 2560, y: 1536})
    expect(await uploadPngFromJxl(await readFile(assetFile(compareTarget, current.url)))).toEqual(Buffer.from(full.bytes))
    expect(await readFile(path.join(folder, 'image.svg'))).toEqual(vector)
  } finally {
    await rm(root, {recursive: true, force: true})
  }
}, 30_000)

test('reuses valid SVG source bytes offline and replaces an unsized SVG cache entry', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-svg-cache-'))
  let requests = 0
  let stopped = false
  const server = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    fetch() {
      requests++
      return new Response(vector, {headers: {'Content-Type': 'image/svg+xml'}})
    },
  })
  try {
    const source = 'http://127.0.0.1:' + server.port + '/original.svg'
    const entry: CorpusEntry = {id: 'remote-vector', source}
    expect(await readCorpusSource(entry, root)).toEqual(vector)
    expect(await readCorpusSource(entry, root)).toEqual(vector)
    expect(requests).toBe(1)
    const cached = path.join(root, entry.id, 'source', createHash('sha256').update(source).digest('hex') + '.bin')
    await Bun.write(cached, '<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="50"/></svg>')
    expect(await readCorpusSource(entry, root)).toEqual(vector)
    expect(requests).toBe(2)
    server.stop(true)
    stopped = true
    expect(await readCorpusSource(entry, root)).toEqual(vector)
    const prepared = await prepareCorpusInput(entry, root)
    expect([prepared.width, prepared.height]).toEqual([4096, 3072])
    expect(requests).toBe(2)
  } finally {
    if (!stopped) server.stop(true)
    await rm(root, {recursive: true, force: true})
  }
}, 30_000)

test('supports explicit dimensions and precise viewBoxes without inferring the painted bounds', async () => {
  const sized = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="10" height="10"/></svg>')
  expect(() => validateCorpusSvg(sized)).not.toThrow()
  const full = await (await decodeCorpusSource(sized)).metadata()
  expect([full.width, full.height]).toEqual([4096, 3072])
  const precise = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.125 0.25 1 0.75"><rect width=".5" height=".5"/></svg>')
  const small = await (await decodeCorpusSource(precise)).metadata()
  expect([small.width, small.height, small.hasAlpha]).toEqual([4096, 3072, true])
  await expect(decodeCorpusSource(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="50"/></svg>'))).rejects.toThrow('measurable viewport')
  expect(() => validateCorpusSvg(Buffer.from('<svg width="100%" height="100%"><rect width="100" height="50"/></svg>'))).toThrow('measurable viewport')
  expect(() => validateCorpusSvg(Buffer.from('<svg viewBox="0 0 0 10"/>'))).toThrow('invalid viewBox')
})

test.each([
  '<image href="https://example.invalid/external.png"/>',
  '<image href="file:///private.png"/>',
  '<rect width="10" height="10" fill="url(https://example.invalid/paint.svg#paint)"/>',
  '<style>@import "https://example.invalid/paint.css";</style>',
  '<script>alert(1)</script>',
])('rejects active or external SVG content before rasterization: %s', async content => {
  await expect(decodeCorpusSource(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">' + content + '</svg>'))).rejects.toThrow(/active or external content|external resource/)
})

test('rejects external XML declarations before handing bytes to the SVG loader', async () => {
  const xml = '<?xml version="1.0"?><!DOCTYPE svg SYSTEM "https://example.invalid/external.dtd"><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'
  await expect(decodeCorpusSource(Buffer.from(xml))).rejects.toThrow('active or external content')
})
