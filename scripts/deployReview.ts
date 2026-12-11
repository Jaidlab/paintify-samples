import {randomUUID} from 'node:crypto'
import path from 'node:path'

const dist = path.resolve(import.meta.dir, '../dist/review')
const site = 'paintify-samples'
const next = `.${site}.${randomUUID()}`
const remote = (script: string) => Bun.$`ssh hive ${`sh -ec '${script.replaceAll("'", String.raw`'\''`)}'`}`
const existing = (await remote(`cd ~/serve; mkdir ${next}; if test -d ${site}; then echo yes; fi`).text()).trim()
try {
  // An unchanged multi-gigabyte collection needs neither a second copy on Hive nor a second upload.
  const reuse = existing === 'yes' ? [`--link-dest=../${site}`] : []
  const ssh = process.platform === 'win32' ? '/bin/ssh' : 'ssh' // Use cwRsync’s own SSH, not another Cygwin installation.
  await Bun.$`rsync -rcp --chmod=Du=rwx,Dgo=rx,Fu=rw,Fgo=r -e ${ssh} ${reuse} ./ ${`hive:serve/${next}/`}`.cwd(dist)
  await remote(`cd ~/serve; for f in index.html app.js jxl.worker.js jxl_dec.wasm catalog.json; do test -s ${next}/"$f"; done; if test -e ${site}; then mv -T --exchange ${next} ${site}; else mv -T ${next} ${site}; fi`)
} finally {
  await remote(`cd ~/serve; rm -rf -- ${next}`)
}
console.log(`https://${site}.hive.lan/`)
