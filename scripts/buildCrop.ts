import {copyFile, rm} from 'node:fs/promises'
import path from 'node:path'

import {publishCorpusCatalog} from './cropCatalog.ts'
import {buildJxlApp} from './buildJxlApp.ts'

const root = path.resolve(import.meta.dir, '..')
const outdir = path.join(root, 'dist/crop')
await rm(outdir, {
  recursive: true,
  force: true,
})
await buildJxlApp('crop', outdir)
const acorn = path.dirname(Bun.resolveSync('acorn/package.json', root))
await copyFile(path.join(acorn, 'LICENSE'), path.join(outdir, 'licenses/acorn.txt'))
await copyFile(path.join(root, 'src/lib/crop/vendor/normal-crop/license.txt'), path.join(outdir, 'licenses/normal-crop.txt'))
// Only publish source images. Never copy generation traces, configuration or the workspace wholesale.
const corpus = path.join(root, 'src/corpus')
const target = path.join(outdir, 'samples/corpus')
const samples = await publishCorpusCatalog(corpus, target, path.join(root, 'out/cache/corpus'))
await Bun.write(path.join(outdir, 'entries.json'), JSON.stringify(samples))
console.log(`Built crop desk with ${samples.length} sample originals in dist/crop.`)
