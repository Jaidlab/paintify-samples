import {mkdir, readdir, rm} from 'node:fs/promises'
import path from 'node:path'
import {parseArgs} from 'node:util'

import {readCorpusEntries} from '../src/lib/corpus/entries.ts'
import {buildJxlApp} from './buildJxlApp.ts'
import {discoveryRoot, publishReviewCatalog} from './reviewCatalog.ts'
import {cachePaths} from './cachePaths.ts'

const root = path.resolve(import.meta.dir, '..')
const {values} = parseArgs({args: Bun.argv.slice(2), options: {'include-archives': {type: 'boolean', default: false}, 'results-dir': {type: 'string'}}})
const out = path.join(root, 'out')
const discovery = {includeArchives: values['include-archives'], resultsDir: values['results-dir'] === undefined ? undefined : path.resolve(root, values['results-dir'])}
discoveryRoot(out, discovery) // Reject a bad selection before clearing the previous build.
const outdir = path.join(root, 'dist/review')
// Clear stale assets but keep the directory itself: a running Windows server may hold it open.
await mkdir(outdir, {recursive: true})
await Promise.all((await readdir(outdir)).map(name => rm(path.join(outdir, name), {recursive: true, force: true})))
await buildJxlApp('review', outdir)
const catalog = await publishReviewCatalog(await readCorpusEntries(path.join(root, 'src/corpus')), out, outdir, cachePaths(root), discovery)
await Bun.write(path.join(outdir, 'catalog.json'), JSON.stringify(catalog))
console.log(`Built review SPA for ${catalog.models.length} models in ${outdir}.`)
