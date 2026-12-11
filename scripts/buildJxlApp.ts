import {copyFile, mkdir} from 'node:fs/promises'
import path from 'node:path'
import {publishMark} from './jxlAssets.ts'

const root = path.resolve(import.meta.dir, '..')

/** Both static desks use the native image decoder first and the same self-hosted JXL worker otherwise. */
export async function buildJxlApp(app: 'crop' | 'review', outdir: string) {
  await mkdir(path.join(outdir, 'licenses'), {recursive: true})
  await Bun.build({
    entrypoints: [path.join(root, app, 'app.ts'), path.join(root, 'crop/jxl.worker.ts')],
    naming: {entry: '[name].[ext]'},
    target: 'browser',
    format: 'esm',
    splitting: true,
    minify: true,
    outdir,
  })
  await publishMark(path.join(root, app), outdir)
  for (const file of ['index.html', 'style.css']) {
    await copyFile(path.join(root, app, file), path.join(outdir, file))
  }
  const jxl = path.dirname(Bun.resolveSync('@jsquash/jxl/package.json', root))
  await copyFile(path.join(jxl, 'codec/dec/jxl_dec.wasm'), path.join(outdir, 'jxl_dec.wasm'))
  await copyFile(path.join(jxl, 'LICENSE'), path.join(outdir, 'licenses/jsquash.txt'))
}
