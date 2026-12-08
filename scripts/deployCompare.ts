import path from 'node:path'

const dist = path.resolve(import.meta.dir, '../dist/compare')
// The wildcard Caddy vhost serves ~/serve/<subdomain>. Stage on the same filesystem and swap atomically.
const publish = `set -eu
cd ~/serve
next=$(mktemp -d .paintify-compare.XXXXXXXX)
trap 'rm -rf -- "$next"' EXIT
tar -xf - -C "$next"
test -s "$next/index.html" && test -s "$next/app.js" && test -s "$next/catalog.json" || exit 1
chmod 755 "$next"
if test -e paintify-compare; then mv -T --exchange "$next" paintify-compare; else mv -T "$next" paintify-compare; fi`
// Quote the POSIX script for Hive’s fish login shell. The archive on stdin stays binary.
const command = `sh -c '${publish.replaceAll("'", String.raw`'\''`)}'`
await Bun.$`tar -C ${dist} -cf - . | ssh hive ${command}`
console.log('https://paintify-compare.hive.lan/')
