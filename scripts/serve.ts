import path from 'node:path'

const app = Bun.argv[2]
if (app !== 'review' && app !== 'compare') throw new Error('Expected review or compare')
const root = path.resolve(import.meta.dir, '../dist', app)
const port = Number(app === 'compare' ? Bun.env.COMPARE_PORT ?? 5193 : Bun.env.REVIEW_PORT ?? 5194)
if (!await Bun.file(path.join(root, 'index.html')).exists()) throw new Error(`Build the ${app} app first.`)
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
console.log(`${app}: ${server.url}`)
