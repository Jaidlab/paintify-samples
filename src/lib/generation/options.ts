import {parseArgs} from 'node:util'
import {modelIds, type ModelId} from './providers.ts'
import {maximumSeed} from './schema.ts'
import {isStyleId, styleIds, type StyleId} from '../../styles/index.ts'

function list(values: string[] = []) {
  const ids = new Set(values.flatMap(value => value.split(',')).map(value => value.trim()))
  if (ids.has('')) throw new Error('Empty selection')
  return [...ids]
}
function integer(text: string, min: number, label: string) {
  const value = Number(text)
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value < min) throw new Error(`${label} must be an integer ≥ ${min}`)
  return value
}
export function parseOptions(args: string[]) {
  const multi = {type: 'string', multiple: true} as const
  const flag = {type: 'boolean', default: false} as const
  const {values: v} = parseArgs({args, strict: true, allowPositionals: false, options: {
    'only-image': multi, 'only-model': multi, 'only-style': multi, style: multi, 'only-orb': multi,
    'all-styles': flag, 'all-orbs': flag, 'strict-crops': flag, lossless: flag, resilient: flag,
    'prepare-only': flag, 'dry-run': flag, 'parallel-models': flag, help: {...flag, short: 'h'},
    shots: {type: 'string', default: '1'}, concurrency: {type: 'string', default: '1'},
    attributes: {type: 'string'}, prompt: {type: 'string'}, 'prompt-id': {type: 'string'},
    'input-dir': {type: 'string'}, 'output-dir': {type: 'string'}, 'gallery-dir': {type: 'string'},
  }})
  const models = list(v['only-model'])
  for (const id of models) if (!modelIds.includes(id as ModelId)) throw new Error('Unknown model: ' + id)
  const selectedStyles = list([...(v.style ?? []), ...(v['only-style'] ?? [])])
  for (const id of selectedStyles) if (!isStyleId(id)) throw new Error('Unknown style: ' + id)
  const orbs = list(v['only-orb'])
  const attributes = v.attributes?.split(',').map(a => a.trim())
  if (attributes?.some(a => !/^[a-zA-Z0-9 -]+$/.test(a))) throw new Error('Invalid attributes')
  if (v.prompt !== undefined && (!v.prompt.trim() || attributes || selectedStyles.length || orbs.length || v['all-styles'] || v['all-orbs'])) throw new Error('--prompt needs nonblank text and cannot be combined with styles, Orbs or attributes')
  if (v['prompt-id'] !== undefined && (!v.prompt || !/^[a-z0-9_-]+$/.test(v['prompt-id']))) throw new Error('--prompt-id requires --prompt and a filename-safe ID')
  for (const key of ['input-dir', 'output-dir', 'gallery-dir'] as const) if (v[key] !== undefined && !v[key].trim()) throw new Error('--' + key + ' must not be empty')
  const shots = integer(v.shots, 1, 'shots')
  if (shots > maximumSeed) throw new Error(`shots must be ≤ ${maximumSeed}, as each take is a seed`)
  return {
    help: v.help, models: models.length ? models as ModelId[] : modelIds, images: new Set(list(v['only-image'])),
    styles: v['all-styles'] ? [...styleIds] : selectedStyles as StyleId[], orbs, allOrbs: v['all-orbs'],
    prompt: v.prompt, promptId: v['prompt-id'], attributes,
    shots, concurrency: integer(v.concurrency, 1, 'concurrency'), parallelModels: v['parallel-models'],
    prepareOnly: v['prepare-only'], dryRun: v['dry-run'], strict: v['strict-crops'], lossless: v.lossless, resilient: v.resilient,
    inputDir: v['input-dir'], outputDir: v['output-dir'], galleryDir: v['gallery-dir'],
  }
}
export type Options = ReturnType<typeof parseOptions>
