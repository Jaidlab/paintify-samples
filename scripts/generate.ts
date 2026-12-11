import {randomUUID} from 'node:crypto'
import {homedir} from 'node:os'
import path from 'node:path'

import {writeCache} from '../src/lib/corpus/cache.ts'
import {jsonBytes, runJob, type Job} from '../src/lib/generation/artifact.ts'
import {listInputs, prepareInput} from '../src/lib/generation/inputs.ts'
import {parseOptions} from '../src/lib/generation/options.ts'
import {resolveRequest} from '../src/lib/generation/providers.ts'
import {ResultStore} from '../src/lib/generation/ResultStore.ts'
import {runJobs} from '../src/lib/generation/runJobs.ts'
import {variantsFor} from '../src/lib/generation/variants.ts'
import {cachePaths} from './cachePaths.ts'

const help = `bun run generate [options]
  --only-model IDS     Select models (default: all six)
  --only-image IDS     Select inputs (default: all)
  --style IDS          Select style presets (alias: --only-style); otherwise use each input’s style
  --all-styles         Sweep all built-in presets
  --attributes CSV     Replace default attributes in style prompts
  --only-orb IDS       Add selected Slop Gallery Orbs (or use --all-orbs)
  --gallery-dir PATH   Slop Gallery checkout (default: ~/git/slop.gallery)
  --prompt TEXT        Use this exact prompt instead of presets or Orbs
  --prompt-id ID       Name the custom prompt’s column (default: custom)
  --shots N            Fill seeds 1 through N per request (default: 1)
  --concurrency N      Maximum simultaneous jobs per pool (default: 1)
  --parallel-models    Give each selected model its own pool instead of sharing one
  --strict-crops       Require an explicit crop or a preferred natural aspect ratio
  --lossless           Store lossless JXL instead of quality 90
  --prepare-only       Prepare selected inputs, without planning or generating shots
  --dry-run            Prepare inputs and print the resolved matrix without provider calls
  --resilient          Count upstream failures as skips rather than failures
  --input-dir PATH     Structured corpus or directory of images (default: src/corpus)
  --output-dir PATH    Independent results root (default: out/results)`

export async function generate(args: string[], root = path.resolve(import.meta.dir, '..')) {
  const options = parseOptions(args)
  if (options.help) { console.log(help); return }
  const resolve = (dir: string) => path.resolve(root, dir.replace(/^~(?=[/\\]|$)/, homedir()))
  const cache = cachePaths(root).corpus
  const destination = resolve(options.outputDir ?? 'out/results')
  if (options.galleryDir) options.galleryDir = resolve(options.galleryDir)
  const inputs = await listInputs(resolve(options.inputDir ?? 'src/corpus'), resolve('src/corpus'), options.images)
  const variants = options.prepareOnly ? undefined : await variantsFor(options)
  const jobs: Job[] = []
  for (const entry of inputs) {
    const {upload, mai} = await prepareInput(entry, cache, options.strict, options.models.includes('mai'))
    console.log(`${entry.name}: ${upload.width}×${upload.height}`)
    if (!variants) continue
    // Each take is a seed, which may change the prompt and the provider fields, so every take resolves its own request.
    for (let seed = 1; seed <= options.shots; seed++) {
      for (const variant of variants(entry.override?.style ?? 'painting', seed)) {
        for (const modelId of options.models) {
          const source = modelId === 'mai' ? mai : upload
          const request = resolveRequest(modelId, source, {prompt: variant.prompt, seed, size: entry.override?.size ?? '2K', ratio: entry.override?.ratio})
          if (options.dryRun) console.log(`  ${modelId} / ${variant.kind}:${variant.id} / seed ${seed}: ${JSON.stringify(request.fields)} ${request.prompt}`)
          jobs.push({corpusId: entry.name, modelId, variant, seed, upload: source, request, lossless: options.lossless})
        }
      }
    }
  }
  if (options.prepareOnly) return
  const total = jobs.length
  if (!total) throw new Error('Empty generation matrix')
  console.log(`${total} planned shots → ${destination}`)
  if (options.dryRun) return
  const run = `run-${new Date().toISOString().replaceAll(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`
  const store = new ResultStore(destination, run)

  const summary = {total, generated: 0, existing: 0, rejected: 0, noImage: 0, upstreamError: 0, failed: 0, failures: [] as {label: string; error: string}[]}
  let started = 0
  await runJobs(jobs, options, async job => {
    const position = ++started
    const label = `${job.corpusId} / ${job.modelId} / ${job.variant.kind}:${job.variant.id} / seed ${job.seed}`
    try {
      const status = await runJob(job, store, options.resilient)
      summary[status]++
      console.log(`[${position}/${total}] ${label}: ${status}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      summary.failed++
      summary.failures.push({label, error: message})
      console.error(label + ': ' + message)
    }
  })
  const report = path.join(resolve('out/reports/generation'), run + '.json')
  const result = {...summary, superseded: store.superseded, archive: store.superseded ? store.archive : undefined}
  await writeCache(report, jsonBytes({destination, ...result}))
  if (result.archive) console.log(`Moved ${result.superseded === 1 ? '1 outdated take' : `${result.superseded} outdated takes`} to ${result.archive}`)
  console.log('Run summary: ' + report)
  return result
}

if (import.meta.main && (await generate(Bun.argv.slice(2)))?.failed) process.exitCode = 1
