import {rm} from 'node:fs/promises'
import path from 'node:path'

import {readCorpusEntries} from '../src/lib/corpus/entries.ts'
import {buildJxlApp} from './buildJxlApp.ts'
import {publishMuseCatalog} from './museCatalog.ts'

const root = path.resolve(import.meta.dir, '..')
const outdir = path.join(root, 'dist/muse')
await rm(outdir, {recursive: true, force: true})
await buildJxlApp('muse', outdir)
const catalog = await publishMuseCatalog(await readCorpusEntries(path.join(root, 'src/corpus')), path.join(root, 'out'), outdir)
await Bun.write(path.join(outdir, 'catalog.json'), JSON.stringify(catalog))
console.log(`Built Muse contact sheet: ${catalog.rows.length} items × ${catalog.styles.length} styles.`)
