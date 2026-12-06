import {copyFile, mkdir, rm} from 'node:fs/promises'
import path from 'node:path'

import {readCorpusCatalog} from './cropCatalog.ts'

const root = path.resolve(import.meta.dir, '..')
const app = path.join(root, 'crop')
const outdir = path.join(root, 'dist/crop')
await rm(outdir, {
  recursive: true,
  force: true,
})
await mkdir(path.join(outdir, 'licenses'), {recursive: true})
await Bun.build({
  entrypoints: ['app.ts', 'jxl.worker.ts'].map(file => path.join(app, file)),
  target: 'browser',
  format: 'esm',
  splitting: true, // Fetch the JavaScript parser only when importing a module.
  minify: true,
  outdir,
})
for (const file of ['index.html', 'style.css', 'mark.svg']) {
  await copyFile(path.join(app, file), path.join(outdir, file))
}
const jxl = path.dirname(Bun.resolveSync('@jsquash/jxl/package.json', root))
await copyFile(path.join(jxl, 'codec/dec/jxl_dec.wasm'), path.join(outdir, 'jxl_dec.wasm'))
await copyFile(path.join(jxl, 'LICENSE'), path.join(outdir, 'licenses/jsquash.txt'))
const acorn = path.dirname(Bun.resolveSync('acorn/package.json', root))
await copyFile(path.join(acorn, 'LICENSE'), path.join(outdir, 'licenses/acorn.txt'))
await copyFile(path.join(root, 'src/lib/crop/vendor/normal-crop/license.txt'), path.join(outdir, 'licenses/normal-crop.txt'))
// Only publish source images. Never copy generation traces, configuration or the workspace wholesale.
const corpus = path.join(root, 'src/corpus')
const target = path.join(outdir, 'samples/corpus')
const samples = await readCorpusCatalog(corpus)
await mkdir(target, {recursive: true})
for (const sample of samples) {
  const id = sample.key.slice('corpus/'.length)
  await copyFile(path.join(corpus, id, 'image.jxl'), path.join(target, sample.filename))
}
await Bun.write(path.join(outdir, 'entries.json'), JSON.stringify(samples))
console.log(`Built crop desk with ${samples.length} sample originals in dist/crop.`)
