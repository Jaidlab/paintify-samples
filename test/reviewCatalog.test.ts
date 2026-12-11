import {encode} from '@msgpack/msgpack'
import {expect, test} from 'bun:test'
import {createHash} from 'node:crypto'
import {mkdir, mkdtemp, readdir, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {brotliCompressSync} from 'node:zlib'
import sharp from 'sharp'
import {cachePngAsJxl, uploadPngFromJxl} from '../src/lib/corpus/jxlCache.ts'

import {discoverShots, discoveryRoot, publishReviewCatalog} from '../scripts/reviewCatalog.ts'
import {cachePaths} from '../scripts/cachePaths.ts'
import {writeResultFile} from '../src/lib/generation/resultFile.ts'
import {resultSchema} from '../src/lib/generation/schema.ts'
import {originalUrl, referenceThumbUrl, shotUrl, thumbUrl} from '../src/lib/review/catalog.ts'

test('publishes small item previews even for a corpus with no saved shots', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-item-preview-'))
  try {
    const imagePath = path.join(root, 'input.png')
    await sharp({create: {width: 640, height: 320, channels: 3, background: 'blue'}}).png().toFile(imagePath)
    const dest = path.join(root, 'site')
    const {models, outDir} = await publishReviewCatalog([{id: 'new', imagePath}, {id: 'missing'}], path.join(root, 'out'), dest, cachePaths(root))
    expect(outDir).toBe(path.join(root, 'out').replaceAll('\\', '/'))
    expect(await readdir(root)).not.toContain('out')
    const previews = models.map(model => model.rows.find(row => row.id === 'new')!.thumbnail)
    expect(new Set(previews).size).toBe(1)
    expect(previews[0]).toMatch(/^thumbs\/input-.*\.jxl$/)
    expect(await sharp(await uploadPngFromJxl(await Bun.file(path.join(dest, previews[0]!)).bytes())).metadata()).toMatchObject({width: 240, height: 120})
    expect(models[0]!.rows.find(row => row.id === 'missing')!.thumbnail).toBeUndefined()
    expect(await readdir(path.join(dest, 'originals'))).toEqual([])
  } finally { await rm(root, {recursive: true, force: true}) }
})

test('discovers another results root beneath out/ instead of out/results', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-results-dir-'))
  const out = path.join(root, 'out')
  try {
    const stem = path.join(out, 'experimentation/restyles/item/prompt_woodcut/muse/1/item_prompt_woodcut')
    await Bun.write(stem + '.jxl', 'image')
    await writeResultFile(stem + '.msgpack', {schema: resultSchema, corpusId: 'item', styleId: 'prompt_woodcut', variant: {kind: 'prompt', id: 'woodcut'}, modelId: 'muse', seed: 1, request: {inputSha256: 'a'.repeat(64)}, fingerprint: 'b'.repeat(64), outputSha256: 'c'.repeat(64)}, {})
    await Bun.write(path.join(out, 'results/item/oil/gpt/1/item_oil.jxl'), 'orphan')
    expect(await discoverShots(out)).toEqual([])
    for (const resultsDir of ['experimentation/restyles', path.join(out, 'experimentation/restyles')]) {
      // Sources stay relative to out/, so copied paths and archive builds keep identifying the same file.
      expect((await discoverShots(out, {resultsDir})).map(({source, id, style, model}) => ({source, id, style, model}))).toEqual([{source: 'experimentation/restyles/item/prompt_woodcut/muse/1/item_prompt_woodcut.jxl', id: 'item', style: 'prompt_woodcut', model: 'muse'}])
    }
    expect(await discoverShots(out, {resultsDir: 'missing'})).toEqual([])
    for (const resultsDir of ['', '.', '..', root]) expect(() => discoveryRoot(out, {resultsDir})).toThrow('must be inside')
    expect(() => discoveryRoot(out, {resultsDir: 'results', includeArchives: true})).toThrow('either')
  } finally { await rm(root, {recursive: true, force: true}) }
})

test.skipIf(!Bun.which('cjxl') || !Bun.which('djxl'))('builds model-specific stacks from archived shots and seeded MessagePack pairs', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-muse-'))
  const out = path.join(root, 'out')
  const dest = path.join(root, 'site')
  const write = async (name: string, data: Uint8Array | string) => {
    const file = path.join(out, name)
    await mkdir(path.dirname(file), {recursive: true})
    await Bun.write(file, data)
  }
  try {
    const inputs = await Promise.all(['#ff000080', 'green', 'blue'].map(background => sharp({create: {width: 4, height: 6, channels: 4, background}}).png().toBuffer()))
    inputs[1] = await cachePngAsJxl(path.join(root, 'temp/cache/corpus/item/second.jxl'), inputs[1]!)
    const jxls = await Promise.all(inputs.slice(0, 2).map(bytes => Bun.$`cjxl - - -d 0 -e 1 < ${bytes}`.quiet().arrayBuffer().then(buffer => new Uint8Array(buffer))))
    const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
    const run = async (stem: string, i: number, kind: string, id: string) => {
      await write(stem + '.jxl', jxls[i]!)
      await write(stem + '.json', JSON.stringify({corpusId: 'item', request: {model: 'muse-image-1.0', inputSha256: hash(inputs[i]!)}, variant: {kind, id}, fingerprint: 'same-request', outputSha256: hash(jxls[i]!)}))
    }
    // Same request and filename in two runs, but different output bytes and input crops.
    await run('run_muse_2/item/style_oil.aa', 1, 'style', 'oil')
    await run('run_muse/item/style_oil.aa', 0, 'style', 'oil')
    await run('run_muse/retro_cgi_2/item/prompt_custom.aa', 0, 'prompt', 'custom')
    await run('run_muse/item/orb_paint_seed_0.bb', 0, 'orb', 'paint')
    await Bun.write(path.join(root, 'temp/cache/corpus/item/upload/first.png'), inputs[0]!)
    await write('generated/item/item.muse.painting.bold+tactile.jxl', jxls[0]!)
    await write('generated/item/item.muse.painting.bold+tactile.msgpack.br', brotliCompressSync(encode({error: 'rejected'})))
    await write('generated/item/item.muse.painting.bold+tactile_2.msgpack.br', brotliCompressSync(encode({result: {}, input: {prompt: {images: [{data: inputs[1]}]}}})))
    await write('generated/item/item.gpt.oil.jxl', jxls[0]!)
    await write('generated/item/item.gpt.oil.msgpack.br', brotliCompressSync(encode({result: {}, input: {prompt: {images: [{data: inputs[0]}]}}})))
    await write('corpus/removed/removed.muse.oil.jxl', jxls[0]!)
    const unified = 'results_old/item/shot-1.gpt.style_oil.0123456789abcdef'
    await write(unified + '.jxl', jxls[0]!)
    await write(unified + '.json', JSON.stringify({schema: 'paintify.shot.v1', modelId: 'gpt', corpusId: 'item', variant: {kind: 'style', id: 'oil'}, request: {model: 'example', inputSha256: hash(inputs[1]!)}, outputSha256: hash(jxls[0]!)}))
    expect(await discoverShots(out)).toEqual([]) // Archives alone do not populate a fresh review.
    const take = (root: string, seed: number) => `${root}item/oil/gpt/${seed}/item_oil`
    const seeded = (seed: number) => take('results/', seed)
    const superseded = take('results_superseded/run-x/', 2)
    for (const stem of [...[10, 2, 8, 7].map(seeded), superseded]) {
      const seed = Number(stem.split('/').at(-2))
      await write(stem + '.jxl', seed === 8 ? new Uint8Array([0]) : jxls[0]!)
      const file = path.join(out, stem + '.msgpack')
      await writeResultFile(file, {schema: resultSchema, corpusId: 'item', styleId: 'oil', variant: {kind: 'style', id: 'oil'}, modelId: 'gpt', seed, request: {inputSha256: hash(inputs[2]!)}, fingerprint: hash(inputs[2]!), outputSha256: hash(jxls[0]!)}, {input: {prompt: {images: [{data: inputs[2]}]}}, result: {bytes: new Uint8Array(100_000)}})
      if (seed === 7) await Bun.write(file, (await Bun.file(file).bytes()).subarray(0, 5000)) // Intact header but truncated body.
    }
    await write('experiment/item/prompt_custom/gpt/1/item_prompt_custom.jxl', 'orphan')
    await write(seeded(3) + '.msgpack', 'failed attempt')
    await write('results/item/oil/gpt/4/other_oil.jxl', jxls[0]!)
    for (const noise of ['generated/item/item.muse.abstract.msgpack.br', 'generated/item/shot-2.muse.style_oil.0123456789abcdef.jxl', 'run_muse/item/incomplete.jxl', 'run_muse/run-summary.json']) await write(noise, 'ignore')
    expect((await discoverShots(out)).map(shot => shot.source)).toEqual([2, 8, 10].map(seed => seeded(seed) + '.jxl'))
    const {models} = await publishReviewCatalog([{id: 'item', title: 'Item'}, {id: 'empty'}], out, dest, cachePaths(root), {includeArchives: true})
    expect(await readdir(out)).not.toContain('cache')
    expect(await readdir(path.join(root, 'temp/cache/review/thumbs-jxl-v1'))).toContain(hash(jxls[0]!) + '.jxl')
    const catalog = models.find(m => m.id === 'muse')!
    const row = catalog.rows.find(r => r.id === 'item')!
    const empty = catalog.rows.find(r => r.id === 'empty')!
    const gpt = models.find(m => m.id === 'gpt')!.rows.find(r => r.id === 'item')!.cells.oil!
    expect(gpt.map(s => s.source)).toEqual(['generated/item/item.gpt.oil.jxl', seeded(2) + '.jxl', seeded(10) + '.jxl', unified + '.jxl', superseded + '.jxl'])
    expect(gpt[1]!.original).toBe(hash(inputs[2]!) + '.jxl') // Recovered from plain MessagePack, not the corpus/cache.
    expect(catalog.rows.find(r => r.id === 'removed')!.cells.oil![0]!.original).toBeUndefined()
    expect(row!.title).toBe('Item')
    expect(empty!.cells).toEqual({})
    expect(Object.keys(row!.cells).sort()).toEqual(['oil', 'orb_paint', 'painting', 'retro_cgi_2'])
    const shots = row!.cells.oil!
    const archived = catalog.rows.find(r => r.id === 'removed')!
    expect(archived.thumbnail).toBe(thumbUrl(archived.cells.oil![0]!))
    expect(row.thumbnail).toBe(referenceThumbUrl(models.find(m => m.id === 'gpt')!.rows.find(r => r.id === 'item')!.cells.oil![0]!))
    expect(models.every(model => model.rows.find(r => r.id === 'item')!.thumbnail === row.thumbnail)).toBe(true)
    expect(shots.map(shot => shot.source)).toEqual(['run_muse/item/style_oil.aa.jxl', 'run_muse_2/item/style_oil.aa.jxl'])
    expect(shots.map(shot => shot.original)).toEqual(inputs.slice(0, 2).map(bytes => hash(bytes) + '.jxl'))
    expect(row!.cells.painting![0]!.original).toBe(shots[1]!.original)
    for (const [i, shot] of shots.entries()) {
      expect(await Bun.file(path.join(dest, shotUrl(shot))).bytes()).toEqual(jxls[i]!)
      const decoded = await uploadPngFromJxl(await Bun.file(path.join(dest, originalUrl(shot))).bytes())
      expect(await sharp(decoded).raw().toBuffer()).toEqual(await sharp(inputs[i]!).raw().toBuffer())
      expect(await Bun.file(path.join(dest, referenceThumbUrl(shot))).exists()).toBe(true)
      const thumbnail = await Bun.file(path.join(dest, thumbUrl(shot))).bytes()
      const meta = await sharp(await uploadPngFromJxl(thumbnail)).metadata()
      expect(meta).toMatchObject({width: 4, height: 6})
      if (i === 0) expect(meta.hasAlpha).toBe(true)
    }
    expect((await readdir(dest)).sort()).toEqual(['originals', 'shots', 'thumbs'])
    for (const dir of ['originals', 'shots', 'thumbs']) expect((await readdir(path.join(dest, dir))).every(name => name.endsWith('.jxl'))).toBe(true)
    expect(await discoverShots(out, {includeArchives: true})).toHaveLength(12) // Publication excludes the damaged JXL after checking its digest.
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})
