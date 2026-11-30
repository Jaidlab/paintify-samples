import path from 'node:path'

const dist = path.resolve(import.meta.dir, '../dist/crop')
// The wildcard Caddy vhost serves ~/serve/<subdomain>. Stage on the same filesystem and swap atomically.
const publish = `set -eu
cd ~/serve
next=$(mktemp -d .paintify-crop.XXXXXXXX)
trap 'rm -rf -- "$next"' EXIT
tar -xf - -C "$next"
test -s "$next/index.html" && test -s "$next/app.js" && test -s "$next/jxl_dec.wasm" || exit 1
chmod 755 "$next"
if test -e paintify-crop; then mv -T --exchange "$next" paintify-crop; else mv -T "$next" paintify-crop; fi`
// Quote the POSIX script for Hive’s fish login shell. The archive on stdin stays binary.
const command = `sh -c '${publish.replaceAll("'", String.raw`'\''`)}'`
await Bun.$`tar -C ${dist} -cf - . | ssh hive ${command}`
console.log('https://paintify-crop.hive.lan/')
