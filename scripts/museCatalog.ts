import type {CorpusEntry} from '../src/lib/corpus/entries.ts'
import type {MuseCatalog, MuseRow} from '../src/lib/muse/catalog.ts'

import {decode} from '@msgpack/msgpack'
import {createHash} from 'node:crypto'
import {copyFile, mkdir, readdir} from 'node:fs/promises'
import path from 'node:path'
import {brotliDecompressSync} from 'node:zlib'
import sharp from 'sharp'

import {writeCache} from '../src/lib/corpus/cache.ts'
import {prepareCorpusUploadInput} from '../src/lib/corpus/prepareUpload.ts'
import styles from '../src/lib/styles.ts'

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const natural = new Intl.Collator('en', {numeric: true})
type Saved = {file: string; source: string; id: string; style: string; inputHash?: string; outputHash?: string}
type Sidecar = {corpusId: string; variant: {kind: string; id: string}; request: {model: string; inputSha256: string}; outputSha256: string}

/** Index only the two generation layouts, and only actual images of current corpus items. */
export async function discoverMuseShots(out: string, ids: Set<string>) {
  const shots: Saved[] = []
  for await (const source of new Bun.Glob('**/*.jxl').scan({cwd: out, onlyFiles: true, absolute: false})) {
    const parts = source.split(/[\\/]/)
    const [run] = parts
    const id = parts.at(-2)!
    if (!ids.has(id)) continue
    const file = path.join(out, source)
    const base = {file, source: parts.join('/'), id}
    if (/^run_muse(?:_\d+)?$/.test(run!)) {
      const sidecar = Bun.file(file.slice(0, -4) + '.json')
      if (!await sidecar.exists()) continue // Incomplete generation.
      const {corpusId, request, variant, outputSha256} = await sidecar.json() as Sidecar
      if (request.model !== 'muse-image-1.0' || corpusId !== id) throw new Error('Unexpected Muse metadata: ' + source)
      const style = variant.kind === 'style' ? variant.id : variant.kind === 'orb' ? `orb_${variant.id}` : variant.kind === 'prompt' ? (parts.length > 3 ? parts.slice(1, -2).join('/') : variant.id) : undefined
      if (!style || !/^[a-f0-9]{64}$/.test(request.inputSha256) || !/^[a-f0-9]{64}$/.test(outputSha256)) throw new Error('Invalid Muse sidecar: ' + source)
      shots.push({...base, style, inputHash: request.inputSha256, outputHash: outputSha256})
    } else if (['generated', 'corpus', 'sunburst-corpus', 'muse-smoke-test'].includes(run!)) {
      const stem = parts.at(-1)!.slice(0, -4)
      const prefix = `${id}.muse.`
      if (!stem.startsWith(prefix)) continue
      const [style] = stem.slice(prefix.length).split('.') // Attributes are shots within their base style.
      if (style) shots.push({...base, style})
    }
  }
  return shots.sort((a, b) => natural.compare(a.source.split('/', 1)[0]!, b.source.split('/', 1)[0]!) || natural.compare(a.source, b.source))
}

/** Read only the input image from the most recent successful legacy trace. Never serve a trace. */
async function traceInput(file: string) {
  const stem = path.basename(file, '.jxl')
  const dir = path.dirname(file)
  const traces = (await readdir(dir)).filter(name => name === stem + '.msgpack.br' || name.startsWith(stem + '_') && /^_\d+\.msgpack\.br$/.test(name.slice(stem.length)))
  for (const name of traces.sort(natural.compare).reverse()) {
    const trace = decode(brotliDecompressSync(await Bun.file(path.join(dir, name)).bytes())) as {result?: unknown; input?: {prompt?: {images?: {data?: Uint8Array}[]}}}
    const bytes = trace.input?.prompt?.images?.[0]?.data
    if (trace.result && bytes instanceof Uint8Array && bytes.length) return bytes
  }
}

const miniature = (image: sharp.Sharp) => image.resize({width: 240, height: 180, fit: 'inside', withoutEnlargement: true}).webp({quality: 82})

export async function publishMuseCatalog(entries: CorpusEntry[], out: string, dest: string): Promise<MuseCatalog> {
  const rows = new Map<string, MuseRow>(entries.map(({id, title}) => [id, {id, title: title || id, cells: Object.create(null)}]))
  const shots = await discoverMuseShots(out, new Set(rows.keys()))
  if (!shots.length) throw new Error('No saved Muse shots found in ' + out)
  const cache = path.join(out, 'cache/corpus')
  const thumbs = path.join(out, 'cache/muse-review/thumbs-v1')
  await Promise.all([cache, thumbs, ...['shots', 'thumbs', 'originals'].map(dir => path.join(dest, dir))].map(dir => mkdir(dir, {recursive: true})))

  // A row can have multiple historical upload crops. Match the bytes, not a cache filename or mtime.
  const cachedInputs = new Map<string, string>()
  for await (const name of new Bun.Glob('**/*.png').scan({cwd: cache, absolute: true, onlyFiles: true})) {
    cachedInputs.set(digest(await Bun.file(name).bytes()), name)
  }
  const originals = new Map<string, string>()
  async function original(bytes: Uint8Array, hash: string) {
    const existing = originals.get(hash)
    if (existing) return existing
    const image = sharp(bytes)
    const {format} = await image.metadata()
    const name = `${hash}.${format === 'jpeg' ? 'jpg' : format === 'webp' ? 'webp' : 'png'}`
    await Bun.write(path.join(dest, 'originals', name), ['jpeg', 'webp', 'png'].includes(format!) ? bytes : await image.png().toBuffer())
    await miniature(sharp(bytes).autoOrient()).toFile(path.join(dest, 'thumbs', name + '.webp'))
    originals.set(hash, name)
    return name
  }

  const thumbnailHashes = new Set<string>()
  const entriesById = new Map(entries.map(entry => [entry.id, entry]))
  const currentInputs = new Map<string, string>()
  const columns = new Set(Object.keys(styles))
  for (const shot of shots) {
    const bytes = await Bun.file(shot.file).bytes()
    const hash = digest(bytes)
    if (shot.outputHash && hash !== shot.outputHash) throw new Error('Output hash mismatch: ' + shot.source)
    let ref = shot.inputHash && originals.get(shot.inputHash)
    let fallback = false
    if (!ref) {
      const cached = shot.inputHash && cachedInputs.get(shot.inputHash)
      const input = cached ? await Bun.file(cached).bytes() : shot.inputHash ? undefined : await traceInput(shot.file)
      if (input) {
        ref = await original(input, shot.inputHash ?? digest(input))
      } else {
        ref = currentInputs.get(shot.id)
        if (!ref) {
          const current = await prepareCorpusUploadInput(entriesById.get(shot.id)!, cache)
          ref = await original(current.bytes, digest(current.bytes))
          currentInputs.set(shot.id, ref)
        }
        fallback = !shot.inputHash || !ref.startsWith(shot.inputHash + '.')
      }
    }
    const cell = rows.get(shot.id)!.cells[shot.style] ??= []
    thumbnailHashes.add(hash)
    columns.add(shot.style)
    cell.push({hash, source: shot.source, original: ref, ...(fallback ? {fallback: true} : {})})
    await Bun.write(path.join(dest, 'shots', hash + '.jxl'), bytes)
  }

  // The sheet and filmstrip share small previews; only the selected shot needs a full JXL in the browser.
  console.log(`Preparing ${thumbnailHashes.size} thumbnails for ${shots.length} shots …`)
  const queue = thumbnailHashes.values()
  async function renderThumbnails() {
    for (const hash of queue) {
      const name = hash + '.webp'
      const cached = path.join(thumbs, name)
      if (!await Bun.file(cached).exists()) {
        const file = path.join(dest, 'shots', hash + '.jxl')
        const jpg = await Bun.$`djxl ${file} - --output_format jpg --pixels_to_jpeg --num_threads=2 --downsampling=4`.quiet().arrayBuffer()
        await writeCache(cached, await miniature(sharp(jpg)).toBuffer())
      }
      await copyFile(cached, path.join(dest, 'thumbs', name))
    }
  }
  await Promise.all(Array.from({length: 4}, renderThumbnails))
  const rank = (style: string) => Object.hasOwn(styles, style) ? 0 : style.startsWith('orb_') ? 1 : 2
  return {styles: [...columns].sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? 0 : natural.compare(a, b))), rows: [...rows.values()]}
}
