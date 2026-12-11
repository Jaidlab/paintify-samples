import {expect, test} from 'bun:test'
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import sharp from 'sharp'

import {readCorpusEntries} from '#src/lib/corpus/entries.ts'
import {prepareCorpusInput} from '#src/lib/corpus/prepare.ts'
import {uploadPngFromJxl} from '#src/lib/corpus/jxlCache.ts'
import {readCorpusSource} from '#src/lib/corpus/source.ts'
import {sampleOptionLabel} from '#src/lib/crop/entries.ts'
import {rectangle} from '#src/lib/crop/geometry.ts'
import {readCorpusCatalog, publishCorpusCatalog} from '../scripts/cropCatalog.ts'
import {padEdges} from './padEdges.ts'

test('source-only entries are discovered without downloading; crop desk and generator share cached source bytes', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-source-'))
  const corpus = path.join(root, 'corpus')
  const cache = path.join(root, 'cache')
  const target = path.join(root, 'public')
  const folder = path.join(corpus, 'remote')
  const raw = Uint8Array.from({length: 12 * 8 * 3}, (_, index) => (index * 7) % 256)
  const jpeg = await sharp(raw, {raw: {width: 12, height: 8, channels: 3}})
    .withMetadata({orientation: 6}).jpeg({quality: 95}).toBuffer()
  const changed = await sharp(raw, {raw: {width: 12, height: 8, channels: 3}}).png().toBuffer()
  const requests: string[] = []
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request) {
      const pathname = new URL(request.url).pathname
      requests.push(pathname)
      if (pathname === '/original.jpg') return new Response(jpeg, {headers: {'Content-Type': 'image/jpeg'}})
      if (pathname === '/changed.png') return new Response(changed, {headers: {'Content-Type': 'image/png'}})
      if (pathname === '/error.html') return new Response('<html>Not an image</html>', {headers: {'Content-Type': 'text/html'}})
      return new Response('Not found', {status: 404})
    },
  })
  let stopped = false
  try {
    const source = 'http://127.0.0.1:' + server.port + '/original.jpg'
    await mkdir(folder, {recursive: true})
    await writeFile(path.join(folder, 'meta.ts'), 'export default ' + JSON.stringify({
      title: 'Remote entry', source, crop: {ratio: 1, radius: 50, x: 100, y: 100},
    }))
    await mkdir(path.join(corpus, 'missing'), {recursive: true})
    await writeFile(path.join(corpus, 'missing', 'meta.ts'), 'export default {title: "No image or source"}')

    const entries = await readCorpusEntries(corpus)
    expect(entries).toHaveLength(1)
    const [entry] = entries
    expect(entry.imagePath).toBeUndefined()
    expect(entry.source).toBe(source)
    const samples = await readCorpusCatalog(corpus)
    expect(samples).toEqual([{
      key: 'corpus/remote', filename: 'remote.jxl', title: 'Remote entry',
      crop: {ratio: 1, radius: 50, x: 100, y: 100},
      url: './samples/corpus/remote.jxl',
    }])
    expect(requests).toEqual([])

    const first = await prepareCorpusInput(entry, cache)
    expect([first.width, first.height]).toEqual([4, 4])
    const oriented = await sharp(jpeg).autoOrient().png().toBuffer()
    // Centered on the oriented 8 × 12 image’s corner, so edge pixels fill the right and bottom halves.
    const box = rectangle({width: 8, height: 12}, entry.crop!)
    expect(box).toEqual({width: 4, height: 4, x: 6, y: 10})
    const expected = padEdges(await sharp(oriented).raw().toBuffer(), {width: 8, height: 12, channels: 3}, box)
    expect(await sharp(first.bytes).raw().toBuffer()).toEqual(expected)
    const sourceCache = path.join(cache, 'remote', 'source', createHash('sha256').update(source).digest('hex') + '.bin')
    expect((await readFile(sourceCache)).equals(jpeg)).toBe(true)
    expect(requests).toEqual(['/original.jpg'])

    const publishedSamples = samples.map(sample => ({...sample, cropValid: true}))
    expect(await publishCorpusCatalog(corpus, target, cache)).toEqual(publishedSamples)
    expect(publishedSamples.map(sampleOptionLabel)).toEqual(['✓ Remote entry'])
    const published = await uploadPngFromJxl(await readFile(path.join(target, 'remote.jxl')))
    const metadata = await sharp(published).metadata()
    expect([metadata.width, metadata.height]).toEqual([8, 12])
    expect(await sharp(published).raw().toBuffer()).toEqual(await sharp(oriented).raw().toBuffer())
    expect(requests).toEqual(['/original.jpg'])
    expect(await readdir(folder)).toEqual(['meta.ts'])

    const changedSource = source.replace('/original.jpg', '/changed.png')
    const second = await prepareCorpusInput({...entry, source: changedSource}, cache)
    expect(second.cachePath).not.toBe(first.cachePath)
    expect(requests).toEqual(['/original.jpg', '/changed.png'])

    const localPath = path.join(root, 'local.png')
    await writeFile(localPath, changed)
    expect(new Uint8Array(await readCorpusSource({...entry, imagePath: localPath}, cache))).toEqual(new Uint8Array(changed))
    expect(requests).toEqual(['/original.jpg', '/changed.png'])

    await expect(readCorpusSource({...entry, source: source.replace('/original.jpg', '/404')}, cache)).rejects.toThrow('HTTP 404')
    await expect(readCorpusSource({...entry, source: source.replace('/original.jpg', '/error.html')}, cache)).rejects.toThrow('Could not download source image')
    await expect(readCorpusSource({...entry, source: 'file:///local.png'}, cache)).rejects.toThrow('Invalid source URL')
    expect(await readdir(path.dirname(sourceCache))).toHaveLength(2)

    server.stop(true)
    stopped = true
    const offline = await prepareCorpusInput(entry, cache)
    expect(offline.cacheHit).toBe(true)
    expect(offline.cachePath).toBe(first.cachePath)
    const changedCrop = await prepareCorpusInput({...entry, crop: {...entry.crop!, x: 0}}, cache)
    expect(changedCrop.cacheHit).toBe(false)
    expect(changedCrop.cachePath).not.toBe(first.cachePath)
    expect(await publishCorpusCatalog(corpus, target, cache)).toEqual(publishedSamples)
  } finally {
    if (!stopped) server.stop(true)
    await rm(root, {recursive: true, force: true})
  }
}, 30_000)

test('valid explicit crops or exact preferred source ratios are marked complete', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-crop-marker-'))
  const corpus = path.join(root, 'corpus')
  const target = path.join(root, 'public')
  const cache = path.join(root, 'cache')
  const fixtures = [
    {id: 'full', width: 7, height: 6, crop: {}, valid: true},
    {id: 'square', width: 8, height: 8, valid: true},
    {id: 'landscape_4_3', width: 8, height: 6, valid: true},
    {id: 'portrait_3_4', width: 6, height: 8, valid: true},
    {id: 'landscape_16_9', width: 16, height: 9, valid: true},
    {id: 'portrait_9_16', width: 9, height: 16, valid: true},
    {id: 'almost_square', width: 674, height: 670, valid: false},
    {id: 'unsupported', width: 3, height: 2, valid: false},
    {id: 'valid', width: 7, height: 6, crop: {ratio: 1, radius: 50}, valid: true},
    {id: 'padded', width: 7, height: 6, crop: {ratio: 1, radius: 150, x: 0}, valid: true},
    {id: 'zero', width: 8, height: 6, crop: {radius: 0}, valid: false},
    {id: 'subpixel', width: 8, height: 6, crop: {ratio: 1, radius: 1}, valid: false},
    {id: 'oversized', width: 8, height: 6, crop: {ratio: 1 / 1000}, valid: false},
  ]
  const images = new Map<string, Uint8Array>()
  for (const {id, width, height} of fixtures) {
    images.set('/' + id + '.png', await sharp({create: {width, height, channels: 3, background: '#112233'}}).png().toBuffer())
  }
  const server = Bun.serve({hostname: '127.0.0.1', port: 0, fetch: request => new Response(images.get(new URL(request.url).pathname))})
  try {
    for (const {id, crop} of fixtures) {
      const source = 'http://127.0.0.1:' + server.port + '/' + id + '.png'
      const dir = path.join(corpus, id)
      await mkdir(dir, {recursive: true})
      await writeFile(path.join(dir, 'meta.ts'), 'export default ' + JSON.stringify({source, crop}))
    }
    const samples = await publishCorpusCatalog(corpus, target, cache)
    const flags = Object.fromEntries(samples.map(sample => [sample.key, sample.cropValid]))
    expect(flags).toEqual(Object.fromEntries(fixtures.map(({id, valid}) => ['corpus/' + id, valid])))
    for (const sample of samples) {
      const fixture = fixtures.find(({id}) => sample.key === 'corpus/' + id)!
      expect(sampleOptionLabel(sample)).toBe((fixture.valid ? fixture.crop ? '✓ ' : '◇ ' : '') + fixture.id)
      expect(Boolean(sample.crop)).toBe(Boolean(fixture.crop))
    }
  } finally {
    server.stop(true)
    await rm(root, {recursive: true, force: true})
  }
})
