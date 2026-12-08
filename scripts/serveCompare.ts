import path from 'node:path'

const root = path.resolve(import.meta.dir, '../dist/compare')
const port = Number(Bun.env.COMPARE_PORT ?? 5193)
if (!await Bun.file(path.join(root, 'index.html')).exists()) throw new Error('Build the comparison app first with bun run compare:build.')
const server = Bun.serve({
  hostname: '127.0.0.1',
  port,
  async fetch(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', {status: 405})
    let pathname: string
    try {
      pathname = decodeURIComponent(new URL(request.url).pathname)
    } catch {
      return new Response('Bad request', {status: 400})
    }
    const filename = path.resolve(root, '.' + pathname.replaceAll('\\', '/'), pathname === '/' ? 'index.html' : '')
    const relative = path.relative(root, filename)
    if (relative.startsWith('..') || path.isAbsolute(relative)) return new Response('Not found', {status: 404})
    const file = Bun.file(filename)
    if (!await file.exists()) return new Response('Not found', {status: 404})
    return new Response(request.method === 'HEAD' ? null : file, {
      headers: {'Content-Type': filename.toLowerCase().endsWith('.jxl') ? 'image/jxl' : file.type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff'},
    })
  },
})
console.log('Source review: ' + server.url)
