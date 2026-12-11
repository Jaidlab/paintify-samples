import type {CorpusEntry} from '../src/lib/corpus/entries.ts'
import type {ReviewCatalog, ReviewRow, ReviewShot} from '../src/lib/review/catalog.ts'

import {decode} from '@msgpack/msgpack'
import {createHash} from 'node:crypto'
import {existsSync} from 'node:fs'
import {copyFile, mkdir, readdir} from 'node:fs/promises'
import path from 'node:path'
import {brotliDecompressSync} from 'node:zlib'
import sharp from 'sharp'

import {writeCache} from '../src/lib/corpus/cache.ts'
import {prepareCorpusUploadInput} from '../src/lib/corpus/prepareUpload.ts'
import {readCachedPng} from '../src/lib/corpus/jxlCache.ts'
import {decodeCorpusSource, isJxl} from '../src/lib/corpus/source.ts'
import {isStyleId, styleIds} from '../src/styles/index.ts'
import * as models from '../src/models.ts'
import {artifactSchema, shotFilename} from '../src/lib/generation/schema.ts'
import {readResultHeader, readResultInput} from '../src/lib/generation/resultFile.ts'
import {inputThumbUrl, referenceThumbUrl, thumbUrl} from '../src/lib/review/catalog.ts'
import {jxlThumbnail, losslessAsset} from './jxlAssets.ts'
import type {CachePaths} from './cachePaths.ts'

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const natural = new Intl.Collator('en', {numeric: true})
type Saved = {file: string; source: string; id: string; model: string; style: string; inputHash?: string; outputHash?: string; resultFile?: string}
type Sidecar = {schema?: string; modelId?: string; corpusId: string; variant: {kind: string; id: string}; request: {model: string; inputSha256: string}; outputSha256: string}

function column({kind, id}: Sidecar['variant'], unified: boolean, parts: string[]) {
  if (typeof id !== 'string' || !id) return
  if (kind === 'style') return id
  if (kind === 'orb') return `orb_${id}`
  if (kind === 'prompt') {
    if (unified) return `prompt_${id}`
    // Historical custom runs named their column after the containing subdirectory.
    return parts.length > 3 ? parts.slice(1, -2).join('/') : id
  }
}

type DiscoveryOptions = {
  includeArchives?: boolean
  /** Another results root beneath out/, absolute or relative to it, discovered instead of out/results. */
  resultsDir?: string
}

/** Resolve the tree to traverse: the active results, another results root or all of out/. */
export function discoveryRoot(out: string, {includeArchives = false, resultsDir}: DiscoveryOptions = {}) {
  if (includeArchives && resultsDir !== undefined) throw new Error('Choose either a results directory or all archives')
  if (includeArchives) return out
  const root = path.resolve(out, resultsDir ?? 'results')
  const relative = path.relative(out, root)
  // Source IDs and the copied file paths stay relative to out/, so a results root must live beneath it.
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error(`Results directory must be inside ${out}: ${root}`)
  return root
}

/** Limit traversal to the active results tree unless archives are requested. Source IDs always stay relative to out/. */
export async function discoverShots(out: string, options: DiscoveryOptions = {}) {
  const shots: Saved[] = []
  const root = discoveryRoot(out, options)
  if (!existsSync(root)) return shots
  for await (const file of new Bun.Glob('**/*.jxl').scan({cwd: root, onlyFiles: true, absolute: true})) {
    const source = path.relative(out, file)
    const parts = source.split(/[\\/]/)
    const [run] = parts
    const id = parts.at(-2)!
    if (!id || run === 'cache' || run === 'ts') continue
    const base = {file, source: parts.join('/'), id}
    const name = parts.at(-1)!
    // <corpus>/<style>/<model>/<seed>/<corpus>_<style>.jxl, below any results root or its superseded archives
    if (parts.length >= 5 && /^[1-9]\d*$/.test(parts.at(-2)!) && name === `${parts.at(-5)}_${parts.at(-4)}.jxl`) {
      const resultFile = file.slice(0, -4) + '.msgpack'
      const h = await readResultHeader(resultFile)
      if (h?.outputSha256 && h.corpusId === parts.at(-5) && h.styleId === parts.at(-4) && h.modelId === parts.at(-3) && String(h.seed) === parts.at(-2)) {
        shots.push({...base, id: h.corpusId, style: h.styleId, model: h.modelId, inputHash: h.request.inputSha256, outputHash: h.outputSha256, resultFile})
      }
      continue
    }
    const unified = shotFilename.test(name)
    if (unified && await Bun.file(file.slice(0, -4) + '.lock').exists()) continue
    if (unified || /^run_muse(?:_|$)/.test(run!)) {
      const sidecar = Bun.file(file.slice(0, -4) + '.json')
      if (!await sidecar.exists()) continue // Incomplete generation.
      const {schema, modelId, corpusId, request, variant, outputSha256} = await sidecar.json() as Sidecar
      const model = unified ? modelId : 'muse'
      if (!model || (unified ? schema !== artifactSchema : request?.model !== 'muse-image-1.0') || corpusId !== id) throw new Error('Unexpected shot metadata: ' + source)
      const style = column(variant, unified, parts)
      if (!style || !/^[a-f0-9]{64}$/.test(request.inputSha256) || !/^[a-f0-9]{64}$/.test(outputSha256)) throw new Error('Invalid shot sidecar: ' + source)
      shots.push({...base, model, style, inputHash: request.inputSha256, outputHash: outputSha256})
    } else if (['generated', 'corpus', 'sunburst-corpus', 'muse-smoke-test'].includes(run!)) {
      const stem = parts.at(-1)!.slice(0, -4)
      const prefix = `${id}.`
      if (!stem.startsWith(prefix)) continue
      const [model, style] = stem.slice(prefix.length).split('.') // Attributes are shots within their base style.
      if (model && Object.hasOwn(models, model) && style) shots.push({...base, model, style})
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

const miniature = (image: sharp.Sharp) => jxlThumbnail(image, 240, 180)

export async function publishReviewCatalog(entries: CorpusEntry[], out: string, dest: string, {corpus: cache, reviewThumbnails: thumbs}: CachePaths, options?: DiscoveryOptions): Promise<ReviewCatalog> {
  await Promise.all([cache, thumbs, ...['shots', 'thumbs', 'originals'].map(dir => path.join(dest, dir))].map(dir => mkdir(dir, {recursive: true})))
  const shots = await discoverShots(out, options)
  const ids = [...new Set([...entries.map(e => e.id), ...shots.map(s => s.id)])].sort(natural.compare)
  const titles = new Map(entries.map(e => [e.id, e.title || e.id]))
  const matrices = new Map([...new Set([...Object.keys(models), ...shots.map(s => s.model)])].map(model => [model, {
    rows: new Map<string, ReviewRow>(ids.map(id => [id, {id, title: titles.get(id) ?? id, cells: Object.create(null)}])),
    columns: new Set<string>(styleIds),
  }]))

  // A row can have multiple historical upload crops. Match the bytes, not a cache filename or mtime.
  const cachedInputs = new Map<string, string>()
  // Old archives recorded hashes of PNG wire payloads. Keep existing caches readable without publishing them.
  for await (const name of new Bun.Glob('**/*.png').scan({cwd: cache, absolute: true, onlyFiles: true})) {
    cachedInputs.set(digest(await Bun.file(name).bytes()), name)
  }
  const unindexed = new Map<string, string[]>()
  for await (const name of new Bun.Glob('**/*.jxl').scan({cwd: cache, onlyFiles: true})) {
    const id = name.split(/[\\/]/)[0]!
    if (!unindexed.has(id)) unindexed.set(id, [])
    unindexed.get(id)!.push(path.join(cache, name))
  }
  async function cachedInput(id: string, hash: string) {
    const known = cachedInputs.get(hash)
    if (known) return known.endsWith('.jxl') ? readCachedPng(known) : Bun.file(known).bytes()
    // Decode at most once to index each new cache file, and only for inputs needed by this review.
    const pending = unindexed.get(id)
    while (pending?.length) {
      const file = pending.pop()!
      const bytes = await readCachedPng(file)
      if (!bytes) continue
      const key = digest(bytes)
      cachedInputs.set(key, file)
      if (key === hash) return bytes
    }
  }
  const originals = new Map<string, string>()
  async function original(bytes: Uint8Array, hash: string) {
    const existing = originals.get(hash)
    if (existing) return existing
    const name = `${hash}.jxl` // Key by the recorded upload, not the re-encoded display bytes.
    const image = await decodeCorpusSource(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
    const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    const display = isJxl(bytes) ? bytes : await losslessAsset(png ? bytes : await image.clone().png().toBuffer())
    await Bun.write(path.join(dest, 'originals', name), display)
    await Bun.write(path.join(dest, inputThumbUrl(name)), await miniature(image))
    originals.set(hash, name)
    return name
  }

  const thumbnailHashes = new Set<string>()
  const representatives = new Map<string, ReviewShot>()
  const entriesById = new Map(entries.map(entry => [entry.id, entry]))
  const currentInputs = new Map<string, string | undefined>()
  const prepareCurrent = (entry: CorpusEntry) => prepareCorpusUploadInput(entry, cache).catch(error => {
    console.warn(`No reference for ${entry.id}: ${error instanceof Error ? error.message : error}`)
  })
  for (const shot of shots) {
    const {rows, columns} = matrices.get(shot.model)!
    const bytes = await Bun.file(shot.file).bytes()
    const hash = digest(bytes)
    if (shot.outputHash && hash !== shot.outputHash) {
      if (!shot.resultFile) throw new Error('Output hash mismatch: ' + shot.source)
      // The generator moves a damaged pair to the superseded archive before it replaces the take.
      console.warn('Ignoring damaged result: ' + shot.source)
      continue
    }
    let ref = shot.inputHash && originals.get(shot.inputHash)
    let fallback = false
    if (!ref) {
      const cached = shot.inputHash ? await cachedInput(shot.id, shot.inputHash) : undefined
      const input = cached ?? (shot.resultFile ? await readResultInput(shot.resultFile) : await traceInput(shot.file))
      if (input && (!shot.inputHash || digest(input) === shot.inputHash)) {
        ref = await original(input, shot.inputHash ?? digest(input))
      } else {
        ref = currentInputs.get(shot.id)
        const entry = entriesById.get(shot.id)
        if (!currentInputs.has(shot.id) && entry) {
          const current = await prepareCurrent(entry)
          if (current) ref = await original(current.bytes, digest(current.bytes))
          currentInputs.set(shot.id, ref)
        }
        fallback = Boolean(ref && (!shot.inputHash || !ref.startsWith(shot.inputHash + '.')))
      }
    }
    const cell = rows.get(shot.id)!.cells[shot.style] ??= []
    columns.add(shot.style)
    const saved: ReviewShot = {hash, source: shot.source, ...(ref ? {original: ref} : {}), ...(fallback ? {fallback: true} : {})}
    cell.push(saved)
    const representative = representatives.get(shot.id)
    if (!representative || (!representative.original && ref)) representatives.set(shot.id, saved)
    if (!thumbnailHashes.has(hash)) await Bun.write(path.join(dest, 'shots', hash + '.jxl'), bytes)
    thumbnailHashes.add(hash)
  }

  // The sheet and filmstrip share small previews; only the selected shot needs a full JXL in the browser.
  console.log(`Preparing ${thumbnailHashes.size} thumbnails for ${shots.length} shots …`)
  const queue = thumbnailHashes.values()
  async function renderThumbnails() {
    for (const hash of queue) {
      const name = hash + '.jxl'
      const cached = path.join(thumbs, name)
      if (!await Bun.file(cached).exists()) {
        const file = path.join(dest, 'shots', hash + '.jxl')
        const png = await Bun.$`djxl ${file} - --output_format png --num_threads=2 --downsampling=4`.quiet().arrayBuffer()
        await writeCache(cached, await miniature(sharp(png)))
      }
      await copyFile(cached, path.join(dest, 'thumbs', name))
    }
  }
  await Promise.all(Array.from({length: 4}, renderThumbnails))

  // The Items picker identifies the input even when the selected model has no shots of it.
  for (const id of ids) {
    const shot = representatives.get(id)
    let thumbnail: string | undefined
    if (shot) {
      thumbnail = shot.original ? referenceThumbUrl(shot) : thumbUrl(shot)
    } else {
      const entry = entriesById.get(id)
      const current = entry && await prepareCurrent(entry)
      if (current) {
        thumbnail = inputThumbUrl(`${digest(current.bytes)}.jxl`)
        await Bun.write(path.join(dest, thumbnail), await miniature(sharp(current.bytes)))
      }
    }
    if (thumbnail) for (const {rows} of matrices.values()) rows.get(id)!.thumbnail = thumbnail
  }
  const rank = (style: string) => isStyleId(style) ? 0 : style.startsWith('orb_') ? 1 : 2
  return {outDir: path.resolve(out).replaceAll('\\', '/'), models: [...matrices].map(([id, {rows, columns}]) => ({id, styles: [...columns].sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? 0 : natural.compare(a, b))), rows: [...rows.values()]}))}
}
