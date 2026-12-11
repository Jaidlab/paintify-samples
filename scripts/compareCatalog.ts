import type {Candidate, Catalog, ComparisonEntry, ImageAsset, VerdictStatus} from '../compare/types.ts'
import type {CorpusEntry} from '../src/lib/corpus/entries.ts'
import type {CropPreset} from '../src/lib/crop/geometry.ts'

import {createHash} from 'node:crypto'
import {mkdir, readFile} from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

import {readCache, writeCache} from '../src/lib/corpus/cache.ts'
import {prepareCorpusInput} from '../src/lib/corpus/prepare.ts'
import {decodeCorpusSource, isJxl, readCorpusSource} from '../src/lib/corpus/source.ts'
import {rectangle} from '../src/lib/crop/geometry.ts'
import {jxlThumbnail, losslessAsset} from './jxlAssets.ts'

export type SuggestedCandidate = {
  id: string
  label: string
  /** Relative to --candidates; never a developer's absolute path. */
  asset: string
  sourceUrl?: string
  pageUrl?: string
  match: string
  provenance: string
  notes: string
  isVector: boolean
  isVideo: boolean
}

export type Suggestion = {
  id: string
  status: Exclude<VerdictStatus, 'not_audited'>
  summary: string
  confidence?: string
  auditedCurrent: {
    width: number
    height: number
    bytes: number
    format: string
    hasLocalImage: boolean
    title?: string
    sourceUrl?: string
    crop?: CropPreset
  }
  sources: ComparisonEntry['sources']
  candidates: Array<SuggestedCandidate>
}

export type Suggestions = {
  version: 1
  auditDate: string
  /** Entries researched in the latest follow-up pass. */
  focusIds?: Array<string>
  entries: Array<Suggestion>
}

type PublishOptions = {
  outdir: string
  cacheRoot: string
  candidatesRoot: string
  builtAt?: string
}

const statuses = new Set(['recommended', 'review', 'master', 'no_upgrade'])
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex').slice(0, 16)

function safeId(value: string) {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(value)) throw new Error('Invalid comparison asset ID: ' + value)
  return value
}

function httpUrl(value: string) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Expected an HTTP(S) source URL: ' + value)
  return value
}

/** Resolve only files inside the selected audit directory. */
export function candidatePath(root: string, asset: string) {
  if (path.isAbsolute(asset) || path.win32.isAbsolute(asset)) throw new Error('Candidate asset must be relative: ' + asset)
  const target = path.resolve(root, asset)
  const relative = path.relative(path.resolve(root), target)
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('Candidate asset must stay inside --candidates: ' + asset)
  }
  return target
}

export async function readSuggestions(file: string): Promise<Suggestions> {
  const data = JSON.parse(await readFile(file, 'utf8')) as Suggestions
  if (data.version !== 1 || typeof data.auditDate !== 'string' || !Array.isArray(data.entries)) {
    throw new Error('Expected comparison suggestions version 1')
  }
  const ids = new Set<string>()
  for (const entry of data.entries) {
    safeId(entry.id)
    if (ids.has(entry.id)) throw new Error('Duplicate suggestion ID: ' + entry.id)
    ids.add(entry.id)
    if (!statuses.has(entry.status) || !entry.auditedCurrent || !Array.isArray(entry.candidates) || !Array.isArray(entry.sources)) {
      throw new Error('Invalid comparison suggestion: ' + entry.id)
    }
    for (const source of entry.sources) httpUrl(source.url)
    const candidateIds = new Set<string>()
    for (const candidate of entry.candidates) {
      safeId(candidate.id)
      if (candidateIds.has(candidate.id)) throw new Error('Duplicate candidate ID for ' + entry.id + ': ' + candidate.id)
      candidateIds.add(candidate.id)
      if (candidate.sourceUrl) httpUrl(candidate.sourceUrl)
      if (candidate.pageUrl) httpUrl(candidate.pageUrl)
    }
  }
  if (data.focusIds !== undefined && (!Array.isArray(data.focusIds)
    || data.focusIds.some(id => !ids.has(id)) || new Set(data.focusIds).size !== data.focusIds.length)) {
    throw new Error('Latest audit entries must be unique known suggestion IDs')
  }
  return data
}

async function sourceFormat(bytes: Buffer) {
  if (isJxl(bytes)) return 'jxl'
  const metadata = await sharp(bytes).metadata()
  if (!metadata.format) throw new Error('Could not detect original image format')
  return metadata.format
}

async function publishFile(outdir: string, entryId: string, name: string, bytes: Uint8Array) {
  const parts = ['assets', safeId(entryId), name]
  const target = path.join(outdir, ...parts)
  await mkdir(path.dirname(target), {recursive: true})
  await Bun.write(target, bytes)
  return './' + parts.map(part => encodeURIComponent(part)).join('/')
}

async function publishThumbnail(outdir: string, entryId: string, prefix: string, display: Uint8Array) {
  const bytes = await jxlThumbnail(sharp(display), 256, 224)
  return publishFile(outdir, entryId, prefix + '-thumb-' + digest(bytes) + '.jxl', bytes)
}

async function publishDisplay(outdir: string, entryId: string, prefix: string, bytes: Uint8Array) {
  return publishFile(outdir, entryId, `${prefix}-${digest(bytes)}.jxl`, bytes)
}

async function publishCurrent(entry: CorpusEntry, options: PublishOptions): Promise<ImageAsset> {
  // Reuse the production decoder and exact crop algorithm, including JPEG XL and EXIF orientation.
  const full = await prepareCorpusInput({...entry, crop: undefined}, options.cacheRoot)
  const original = await readCorpusSource(entry, options.cacheRoot)
  const format = await sourceFormat(original)
  const url = await publishDisplay(options.outdir, entry.id, 'current', format === 'jxl' ? original : await readFile(full.cachePath))
  const thumbnail = await publishThumbnail(options.outdir, entry.id, 'current', full.bytes)
  const current: ImageAsset = {
    url,
    thumbnail,
    width: full.width,
    height: full.height,
    bytes: original.byteLength,
    format,
    downloadUrl: url,
    ...(entry.source ? {sourceUrl: entry.source} : {}),
  }
  if (entry.crop) {
    const crop = await prepareCorpusInput(entry, options.cacheRoot)
    const box = rectangle({width: full.width, height: full.height}, entry.crop)
    current.crop = {
      url: await publishDisplay(options.outdir, entry.id, 'current-crop', await readFile(crop.cachePath)),
      width: crop.width,
      height: crop.height,
      x: box.x,
      y: box.y,
    }
  }
  return current
}

async function candidateBytes(entryId: string, candidate: SuggestedCandidate, options: PublishOptions) {
  const file = candidatePath(options.candidatesRoot, candidate.asset)
  const cached = await readCache(file)
  if (cached) return cached
  const restore = 'Restore ' + candidate.asset + ' under --candidates (currently ' + options.candidatesRoot + ').'
  if (candidate.isVideo || candidate.isVector || !candidate.sourceUrl) {
    throw new Error('Missing staged candidate for ' + entryId + '. ' + restore + ' The source is not a directly downloadable raster image.')
  }
  try {
    const response = await fetch(httpUrl(candidate.sourceUrl), {
      headers: {Accept: 'image/*'},
      signal: AbortSignal.timeout(60_000),
    })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    const bytes = Buffer.from(await response.arrayBuffer())
    const image = await decodeCorpusSource(bytes)
    await image.stats()
    // Only validated original bytes enter the candidate cache.
    await writeCache(file, bytes)
    console.log('  downloaded candidate: ' + entryId + '/' + candidate.id)
    return bytes
  } catch (error) {
    throw new Error('Could not retrieve candidate ' + entryId + '/' + candidate.id + '. ' + restore, {cause: error})
  }
}

async function publishCandidate(entryId: string, candidate: SuggestedCandidate, options: PublishOptions): Promise<Candidate> {
  const original = await candidateBytes(entryId, candidate, options)
  const format = await sourceFormat(original)
  const isVector = format === 'svg'
  if (isVector !== candidate.isVector) throw new Error('Candidate format disagrees with vector metadata: ' + entryId + '/' + candidate.id)
  const image = await decodeCorpusSource(original)
  const display = await image.png().toBuffer({resolveWithObject: true})
  const {width, height} = display.info
  const url = await publishDisplay(options.outdir, entryId, candidate.id, format === 'jxl' ? original : await losslessAsset(display.data))
  const thumbnail = await publishThumbnail(options.outdir, entryId, candidate.id, display.data)
  return {
    id: candidate.id,
    label: candidate.label,
    url,
    thumbnail,
    width,
    height,
    bytes: original.byteLength,
    format,
    downloadUrl: url,
    ...(candidate.sourceUrl ? {sourceUrl: candidate.sourceUrl} : {}),
    ...(candidate.pageUrl ? {pageUrl: candidate.pageUrl} : {}),
    match: candidate.match,
    provenance: candidate.provenance,
    notes: candidate.notes,
    isVector,
    isVideo: candidate.isVideo,
  }
}

function observedChanges(entry: CorpusEntry, current: ImageAsset, suggestion: Suggestion) {
  const old = suggestion.auditedCurrent
  const changes: string[] = []
  let sourceChanged = false
  if (entry.title !== old.title) changes.push('Title changed since the audit.')
  if (JSON.stringify(entry.crop) !== JSON.stringify(old.crop)) changes.push('Saved crop changed since the audit.')
  if (entry.source !== old.sourceUrl) {
    changes.push('Source URL changed since the audit.')
    if (!entry.imagePath) sourceChanged = true
  }
  if (Boolean(entry.imagePath) !== old.hasLocalImage) {
    changes.push('The choice of local image or remote source changed since the audit.')
    sourceChanged = true
  }
  if (current.width !== old.width || current.height !== old.height) {
    changes.push('Source dimensions changed from ' + old.width + ' × ' + old.height + ' to ' + current.width + ' × ' + current.height + '.')
    sourceChanged = true
  }
  if (current.bytes !== old.bytes) {
    changes.push('Original byte count changed since the audit.')
    sourceChanged = true
  }
  return {changes, sourceChanged}
}

/** Build only public image assets and the comparison contract; never publish the private audit wholesale. */
export async function publishComparisonCatalog(corpus: Array<CorpusEntry>, suggestions: Suggestions, options: PublishOptions): Promise<Catalog> {
  const lookup = new Map(suggestions.entries.map(entry => [entry.id, entry]))
  const entries = new Array<ComparisonEntry>(corpus.length)
  let next = 0
  // Bound full-resolution decodes so a large corpus does not require all images in memory at once.
  await Promise.all(Array.from({length: Math.min(3, corpus.length)}, async () => {
    while (next < corpus.length) {
      const index = next++
      const entry = corpus[index]
      try {
        const current = await publishCurrent(entry, options)
        const suggestion = lookup.get(entry.id)
        const candidates: Candidate[] = []
        for (const candidate of suggestion?.candidates ?? []) candidates.push(await publishCandidate(entry.id, candidate, options))
        const observed = suggestion ? observedChanges(entry, current, suggestion) : undefined
        entries[index] = {
          id: entry.id,
          title: entry.title ?? entry.id,
          status: observed?.sourceChanged ? candidates.length ? 'review' : 'not_audited' : suggestion?.status ?? 'not_audited',
          summary: suggestion
            ? (observed?.sourceChanged ? 'The current source changed after this audit; review the historical finding against the new image. ' : '') + suggestion.summary
            : 'Added to the corpus after the ' + suggestions.auditDate + ' audit. A source comparison has not yet been completed for this entry.',
          ...(suggestion?.confidence ? {confidence: suggestion.confidence} : {}),
          sources: suggestion?.sources ?? [],
          current,
          candidates,
          ...(observed?.changes.length ? {changedSinceAudit: observed.changes} : {}),
        }
      } catch (error) {
        throw new Error('Could not prepare comparison entry ' + entry.id + ': ' + (error instanceof Error ? error.message : String(error)), {cause: error})
      }
    }
  }))
  return {
    version: 1,
    auditDate: suggestions.auditDate,
    ...(suggestions.focusIds ? {focusIds: suggestions.focusIds.filter(id => entries.some(entry => entry.id === id))} : {}),
    builtAt: options.builtAt ?? new Date().toISOString(),
    entries,
  }
}
