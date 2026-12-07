import {encode} from '@msgpack/msgpack'
import {expect, test} from 'bun:test'
import {createHash} from 'node:crypto'
import {mkdir, mkdtemp, readdir, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {brotliCompressSync} from 'node:zlib'
import sharp from 'sharp'

import {discoverMuseShots, publishMuseCatalog} from '../scripts/museCatalog.ts'
import {originalUrl, referenceThumbUrl, shotUrl, thumbUrl} from '../src/lib/muse/catalog.ts'

test('builds playable stacks from saved outputs, not request counts, traces or run summaries', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-muse-'))
  const out = path.join(root, 'out')
  const dest = path.join(root, 'site')
  const write = async (name: string, data: Uint8Array | string) => {
    const file = path.join(out, name)
    await mkdir(path.dirname(file), {recursive: true})
    await Bun.write(file, data)
  }
  try {
    const inputs = await Promise.all(['red', 'green'].map(background => sharp({create: {width: 4, height: 6, channels: 3, background}}).png().toBuffer()))
    const jxls = await Promise.all(inputs.map(bytes => Bun.$`cjxl - - -d 0 -e 1 < ${bytes}`.quiet().arrayBuffer().then(buffer => new Uint8Array(buffer))))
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
    await write('cache/corpus/item/upload/first.png', inputs[0]!)
    await write('cache/corpus/item/second.png', inputs[1]!)
    await write('generated/item/item.muse.painting.bold+tactile.jxl', jxls[0]!)
    await write('generated/item/item.muse.painting.bold+tactile.msgpack.br', brotliCompressSync(encode({error: 'rejected'})))
    await write('generated/item/item.muse.painting.bold+tactile_2.msgpack.br', brotliCompressSync(encode({result: {}, input: {prompt: {images: [{data: inputs[1]}]}}})))
    for (const noise of ['generated/item/item.muse.abstract.msgpack.br', 'generated/item/item.gpt.oil.jxl', 'corpus/removed/removed.muse.oil.jxl', 'run_muse/item/incomplete.jxl', 'run_muse/run-summary.json']) await write(noise, 'ignore')
    const catalog = await publishMuseCatalog([{id: 'item', title: 'Item'}, {id: 'empty'}], out, dest)
    const [row, empty] = catalog.rows
    expect(row!.title).toBe('Item')
    expect(empty!.cells).toEqual({})
    expect(Object.keys(row!.cells).sort()).toEqual(['oil', 'orb_paint', 'painting', 'retro_cgi_2'])
    const shots = row!.cells.oil!
    expect(shots.map(shot => shot.source)).toEqual(['run_muse/item/style_oil.aa.jxl', 'run_muse_2/item/style_oil.aa.jxl'])
    expect(shots.map(shot => shot.original)).toEqual(inputs.map(bytes => hash(bytes) + '.png'))
    expect(row!.cells.painting![0]!.original).toBe(shots[1]!.original)
    for (const [i, shot] of shots.entries()) {
      expect(await Bun.file(path.join(dest, shotUrl(shot))).bytes()).toEqual(jxls[i]!)
      expect(await Bun.file(path.join(dest, originalUrl(shot))).bytes()).toEqual(new Uint8Array(inputs[i]!))
      expect(await Bun.file(path.join(dest, referenceThumbUrl(shot))).exists()).toBe(true)
      const thumbnail = await Bun.file(path.join(dest, thumbUrl(shot))).bytes()
      expect((await sharp(thumbnail).metadata()).format).toBe('webp')
    }
    expect((await readdir(dest)).sort()).toEqual(['originals', 'shots', 'thumbs'])
    expect((await discoverMuseShots(out, new Set(['empty']))).length).toBe(0)
  } finally {
    await rm(root, {recursive: true, force: true})
  }
})
