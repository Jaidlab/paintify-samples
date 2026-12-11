import {copyFile, mkdir, rm} from 'node:fs/promises'
import path from 'node:path'
import {parseArgs} from 'node:util'

import {readCorpusEntries} from '../src/lib/corpus/entries.ts'
import {publishComparisonCatalog, readSuggestions} from './compareCatalog.ts'
import {publishMark} from './jxlAssets.ts'
import {cachePaths} from './cachePaths.ts'

const root = path.resolve(import.meta.dir, '..')
const {values} = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    candidates: {type: 'string'},
    help: {type: 'boolean', short: 'h'},
  },
  strict: true,
})
if (values.help) {
  console.log('Build the static corpus comparison in dist/compare.')
  console.log('Usage: bun scripts/buildCompare.ts [--candidates path/to/staged-audit-images]')
  console.log('Default candidates: private/agent/downloads/corpus-quality-<auditDate>')
  process.exit(0)
}

const outdir = path.join(root, 'dist/compare')
const suggestions = await readSuggestions(path.join(root, 'compare/suggestions.json'))
const candidatesRoot = values.candidates
  ? path.resolve(values.candidates)
  : path.join(root, 'private/agent/downloads/corpus-quality-' + suggestions.auditDate)
const corpus = await readCorpusEntries(path.join(root, 'src/corpus'))
await rm(outdir, {recursive: true, force: true})
await mkdir(outdir, {recursive: true})
const catalog = await publishComparisonCatalog(corpus, suggestions, {
  outdir,
  candidatesRoot,
  cacheRoot: cachePaths(root).corpus,
})
await Bun.write(path.join(outdir, 'catalog.json'), JSON.stringify(catalog))
const result = await Bun.build({
  entrypoints: [path.join(root, 'compare/app.ts')],
  outdir,
  target: 'browser',
  minify: true,
  naming: '[name].[ext]',
})
if (!result.success) throw new AggregateError(result.logs, 'Comparison app bundling failed')
await publishMark(path.join(root, 'compare'), outdir)
for (const file of ['index.html', 'style.css']) {
  await copyFile(path.join(root, 'compare', file), path.join(outdir, file))
}
const candidateCount = catalog.entries.reduce((sum, entry) => sum + entry.candidates.length, 0)
const changes = catalog.entries.filter(entry => entry.changedSinceAudit?.length).length
const unaudited = catalog.entries.filter(entry => entry.status === 'not_audited').length
console.log('Built comparison: ' + catalog.entries.length + ' live images, ' + candidateCount + ' candidates, ' + unaudited + ' not audited, ' + changes + ' changed metadata.')
console.log('Static output: dist/compare')
