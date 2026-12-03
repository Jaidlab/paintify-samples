import type {Sample} from '../src/lib/crop/entries.ts'

import {existsSync} from 'node:fs'
import {copyFile, mkdir, rm} from 'node:fs/promises'
import path from 'node:path'

import {supportedFilename} from '../src/lib/crop/entries.ts'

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
const samples: Array<Sample> = []
const keys = new Set<string>
for (const group of ['input', 'corpus']) {
  const dir = path.join(root, 'src', group)
  // A checkout without local sample media is still a working drop editor.
  if (!existsSync(dir)) {
    continue
  }
  const target = path.join(outdir, 'samples', group)
  await mkdir(target, {recursive: true})
  for await (const relative of new Bun.Glob('**/*').scan({
    cwd: dir,
    onlyFiles: true,
  })) {
    if (!supportedFilename.test(relative)) {
      continue
    }
    const {base: filename, name} = path.parse(relative)
    const key = `${group}/${name}`
    if (keys.has(key)) {
      throw new Error(`Duplicate sample entry: ${key}`)
    }
    keys.add(key)
    await copyFile(path.join(dir, relative), path.join(target, filename))
    samples.push({
      key,
      filename,
      url: `./samples/${group}/${encodeURIComponent(filename)}`,
    })
  }
}
samples.sort((a, b) => a.key.localeCompare(b.key, 'en'))
await Bun.write(path.join(outdir, 'entries.json'), JSON.stringify(samples))
console.log(`Built crop desk with ${samples.length} sample originals in dist/crop.`)
