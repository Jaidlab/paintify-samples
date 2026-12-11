import path from 'node:path'
import sharp from 'sharp'
import {readCorpusEntries, type CorpusEntry} from '../corpus/entries.ts'
import {prepareCorpusUploadInput, prepareUploadInput} from '../corpus/prepareUpload.ts'
import {hasPreferredRatio} from '../crop/aspects.ts'
import {isStyleId, type StyleId} from '../../styles/index.ts'
import {ratios, sha256, sizes, type Ratio, type Size, type Upload} from './providers.ts'
type GenerationInput = {name: string; inputPath: string; corpus?: CorpusEntry}
type InputOverride = {style?: StyleId; ratio?: Ratio; size?: Size; source?: string}
const imageExtensions = new Set(['.avif', '.bmp', '.gif', '.jpeg', '.jpg', '.jxl', '.png', '.tif', '.tiff', '.webp'])
async function readInputOverrides(inputConfigPath: string): Promise<Record<string, InputOverride>> {
  if (!(await Bun.file(inputConfigPath).exists())) return {}
  const parsed = Bun.YAML.parse(await Bun.file(inputConfigPath).text()) as unknown
  if (parsed == null) return {}
  if (typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`Invalid ${inputConfigPath}: expected an object`)

  const result: Record<string, InputOverride> = Object.create(null)
  for (const [name, value] of Object.entries(parsed)) {
    if (typeof value !== "object" || value == null || Array.isArray(value)) throw new Error(`Invalid config for input ${name}: expected an object`)
    const entry = value as Record<string, unknown>
    const unknownKeys = Object.keys(entry).filter(key => !["style", "ratio", "size", "source"].includes(key))
    if (unknownKeys.length) throw new Error(`Unknown config key(s) for input ${name}: ${unknownKeys.join(", ")}`)
    if (entry.source !== undefined && typeof entry.source !== "string") throw new Error(`Invalid source for input ${name}: expected a string`)
    if (entry.style !== undefined && !isStyleId(entry.style)) throw new Error(`Unknown style for input ${name}: ${String(entry.style)}`)
    if (entry.ratio !== undefined && !ratios.has(entry.ratio as Ratio)) throw new Error(`Unsupported ratio for input ${name}: ${String(entry.ratio)}`)
    if (entry.size !== undefined && !sizes.has(entry.size as Size)) throw new Error(`Unsupported size for input ${name}: ${String(entry.size)}`)
    result[name] = entry as InputOverride
  }
  return result
}
export async function listInputs(inputRoot: string, defaultCorpus: string, onlyImages: Set<string>) {
  const corpusEntries = await readCorpusEntries(inputRoot)
  const inputs: GenerationInput[] = []
  if (inputRoot === defaultCorpus || corpusEntries.length) {
    for (const corpus of corpusEntries) inputs.push({name: corpus.id, inputPath: corpus.imagePath ?? path.join(inputRoot, corpus.id, 'meta.ts'), corpus})
  } else {
    for await (const relative of new Bun.Glob('**/*').scan({cwd: inputRoot, onlyFiles: true})) {
      if (imageExtensions.has(path.extname(relative).toLowerCase())) inputs.push({name: path.parse(relative).name, inputPath: path.resolve(inputRoot, relative)})
    }
  }
  inputs.sort((a, b) => a.name.localeCompare(b.name, 'en'))
  if (!inputs.length) throw new Error(`No input files found in ${inputRoot}`)
  const overrides = await readInputOverrides(inputRoot + '.yml')
  const names = new Set<string>()
  for (const {name} of inputs) {
    if (name === '.' || name === '..') throw new Error(`Invalid input basename: ${name}`)
    if (names.has(name)) throw new Error(`Duplicate input basename: ${name}`)
    names.add(name)
  }
  const missing = Object.keys(overrides).filter(name => !names.has(name))
  if (missing.length) throw new Error('Config found for missing inputs: ' + missing.join(', '))
  const unknown = [...onlyImages].filter(name => !names.has(name))
  if (unknown.length) throw new Error('Unknown images: ' + unknown.join(', '))
  return inputs.filter(({name}) => !onlyImages.size || onlyImages.has(name)).map(input => ({...input, override: overrides[input.name]}))
}

async function readFlatUpload(file: string, dir: string) {
  const bytes = await Bun.file(file).bytes()
  const {format, compression} = await sharp(bytes).metadata()
  const mediaType = compression === 'av1' ? 'image/avif' : 'image/' + format
  return prepareUploadInput({bytes, mediaType}, dir)
}

/** Hold only filenames and digests between preflight and execution, not the entire decoded corpus. */
export async function prepareInput({name, inputPath, corpus}: GenerationInput, cacheRoot: string, strict: boolean, needsMai: boolean) {
  const extension = path.extname(inputPath).toLowerCase()
  const uploadDir = path.join(cacheRoot, name, 'upload')
  const input = corpus || extension === '.jxl'
    ? await prepareCorpusUploadInput(corpus ?? {id: name, imagePath: inputPath}, cacheRoot)
    : await readFlatUpload(inputPath, uploadDir)
  const {width, height} = 'width' in input ? input : await sharp(input.bytes).metadata()
  if (!width || !height) throw new Error('Missing input dimensions: ' + name)
  if (strict && !corpus?.crop && !hasPreferredRatio({width, height})) throw new Error('Crop missing: ' + name)
  const upload: Upload = {width, height, hash: sha256(input.bytes), file: 'cachePath' in input ? input.cachePath : inputPath, mediaType: input.mediaType, ...('cachePath' in input ? {conversion: 'cached-jxl' as const} : {})}
  let mai = upload
  if (needsMai && !['image/png', 'image/jpeg'].includes(upload.mediaType)) {
    const bytes = await sharp(input.bytes).png().toBuffer()
    // MAI needs PNG for these otherwise unchanged flat inputs. Recreate it in memory, not as a second image file.
    mai = {...upload, hash: sha256(bytes), mediaType: 'image/png', conversion: 'source-to-png'}
  }
  return {upload, mai}
}
