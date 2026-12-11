import {decode} from '@msgpack/msgpack'
import {expect, test} from 'bun:test'
import {existsSync} from 'node:fs'
import {mkdtemp, readdir, rm} from 'node:fs/promises'
import {homedir, tmpdir} from 'node:os'
import path from 'node:path'
import sharp from 'sharp'

import {generate} from '../scripts/generate.ts'
import {encodeLosslessPng} from '../src/encodeJxl.ts'
import {artifactMetadata, type Job} from '../src/lib/generation/artifact.ts'
import {loadPromptOrbs, orbPrompt} from '../src/lib/generation/orbs.ts'
import {ResultStore} from '../src/lib/generation/ResultStore.ts'
import {maximumSeed, styleIdFor} from '../src/lib/generation/schema.ts'
import {parseOptions} from '../src/lib/generation/options.ts'
import {isContentRejection, modelIds, resolveRequest, sha256} from '../src/lib/generation/providers.ts'
import {variantsFor} from '../src/lib/generation/variants.ts'
import {styleIds, styles} from '../src/styles/index.ts'
import makePrompt from '../src/makePrompt.ts'

test('default matrix is one per-entry style and one seed per model, with no gallery dependency', async () => {
  const options = parseOptions(['--gallery-dir', 'does-not-exist'])
  expect(options.models).toEqual(modelIds)
  expect(options.shots).toBe(1)
  expect((await variantsFor(options))('watercolor', 1).map(v => v.id)).toEqual(['watercolor'])
  const allStyles = (await variantsFor(parseOptions(['--all-styles'])))('oil', 1)
  expect(allStyles.map(v => v.id)).toEqual([...styleIds])
  expect((await variantsFor(parseOptions(['--style', 'planes'])))('oil', 1)).toEqual([{kind: 'style', id: 'planes', title: 'planes', prompt: styles.planes.prompt}])
  expect(parseOptions(['--shots', String(maximumSeed)]).shots).toBe(maximumSeed)
  for (const shots of ['0', String(maximumSeed + 1)]) expect(() => parseOptions(['--shots', shots])).toThrow()
  expect(() => parseOptions(['--seed', '1'])).toThrow()
  expect(() => parseOptions(['--only-style', 'oil', '--prompt', 'x'])).toThrow()
  expect(() => parseOptions(['--only-model', 'unknown'])).toThrow()
})

test('the seed picks the wording of sampled styles, the same for every input and model', async () => {
  const variants = await variantsFor(parseOptions(['--style', 'ps1,planes']))
  const [sampled, fixed] = variants('oil', 1)
  expect(sampled).toEqual({kind: 'style', id: 'ps1', title: 'ps1', prompt: makePrompt({style: 'ps1', seed: 1})})
  expect(fixed!.prompt).toBe(styles.planes.prompt)
  expect(variants('watercolor', 1)).toEqual(variants('oil', 1))
  const seeds = Array.from({length: 32}, (_, index) => variants('oil', index + 1))
  expect(new Set(seeds.map(([prompt]) => prompt!.prompt)).size).toBeGreaterThan(1)
  expect(new Set(seeds.map(([, prompt]) => prompt!.prompt))).toEqual(new Set([styles.planes.prompt]))
})

test('Orbs ask with their own prompt for the seed of the take', async () => {
  const gallery = await mkdtemp(path.join(tmpdir(), 'paintify-gallery-'))
  try {
    await Bun.write(path.join(gallery, 'src/orbs/index.ts'), `export const promptOrbs = [
  {id: 'paint', title: 'Paint Orb', prompt: seed => 'paint ' + seed},
  {id: 'still', title: 'Still Orb', prompt: () => 'still'},
]`)
    const variants = await variantsFor(parseOptions(['--all-orbs', '--gallery-dir', gallery]))
    expect(variants('oil', 7)).toEqual([{kind: 'orb', id: 'paint', title: 'Paint Orb', prompt: 'paint 7'}, {kind: 'orb', id: 'still', title: 'Still Orb', prompt: 'still'}])
    expect((await variantsFor(parseOptions(['--only-orb', 'still', '--style', 'oil', '--gallery-dir', gallery])))('painting', 2).map(v => v.prompt)).toEqual([makePrompt({style: 'oil'}), 'still'])
    await expect(variantsFor(parseOptions(['--only-orb', 'frost', '--gallery-dir', gallery]))).rejects.toThrow('Unknown Orb: frost')
  } finally { await rm(gallery, {recursive: true, force: true}) }
})

const slopGallery = path.join(homedir(), 'git/slop.gallery')
test.skipIf(!existsSync(path.join(slopGallery, 'src/orbs/index.ts')))('reads every prompt orb of the local Slop Gallery checkout', async () => {
  const orbs = await loadPromptOrbs(slopGallery)
  expect(orbs.length).toBeGreaterThan(0)
  for (const orb of orbs) for (const seed of [1, maximumSeed]) expect(orbPrompt(orb, seed)).toBe(orbPrompt(orb, seed))
})

test('plans adapter-specific fields once, including exact Muse shape unless overridden', () => {
  const upload = {hash: 'hash', width: 154, height: 101, file: 'input', mediaType: 'image/png'}
  const request = (id: typeof modelIds[number]) => resolveRequest(id, upload, {prompt: 'text', seed: 7, size: '1K'})
  expect(request('muse').fields).toMatchObject({size: '154x101', reasoning_strength: 'high'})
  expect(resolveRequest('muse', upload, {prompt: 'text', seed: 7, size: '1K', ratio: '9:16'}).fields.size).toBe('9000x16000')
  expect(request('gpt').fields).toMatchObject({size: '1024x688', quality: 'high'})
  expect(request('imagine').fields.resolution).toBe('2k')
  expect(request('gemini').fields).toEqual({n: 1, resolution: '1K', aspect_ratio: '3:2'})
  expect(request('qwen').fields).toMatchObject({resolution: '1K', seed: 7})
  expect(request('mai').fields).toEqual({n: 1, aspect_ratio: '3:2'})
  for (const id of modelIds) if (id !== 'qwen') expect(request(id).fields).not.toHaveProperty('seed')
})

test('classifies provider moderation blocks as content rejections, not upstream failures', () => {
  const gemini = 'google/gemini-nano-banana-3 failed (400): {"error":{"message":"Gemini blocked this request through content moderation.","code":400,"metadata":{"provider_name":"Google AI Studio","finish_reason":"PROHIBITED_CONTENT","candidate_count":1,"block_reason":"PROHIBITED_CONTENT"}}}'
  expect(isContentRejection(new Error(gemini))).toBe(true)
  expect(isContentRejection(new Error('Upstream error: blocked this request through a proxy'))).toBe(false)
  expect(isContentRejection(new Error('muse-image-1.0 failed (502): Bad Gateway'))).toBe(false)
})

test('a take is its seed and its request identity', () => {
  const upload = {hash: 'hash', width: 800, height: 600, file: 'input', mediaType: 'image/png'}
  const variant = {kind: 'style' as const, id: 'oil', title: 'Oil', prompt: 'paint'}
  const request = resolveRequest('muse', upload, {prompt: variant.prompt, seed: 1, size: '1K'})
  const job: Job = {modelId: 'muse', corpusId: 'example', upload, request, variant, lossless: false, seed: 1}
  const a = artifactMetadata(job)
  expect(a.styleId).toBe('oil')
  expect(styleIdFor({kind: 'orb', id: 'oil'})).toBe('orb_oil')
  expect(styleIdFor({kind: 'prompt', id: 'oil'})).toBe('prompt_oil')
  expect(artifactMetadata({...job, seed: 2})).toEqual({...a, seed: 2})
  const reordered = Object.fromEntries(Object.entries(request.fields).reverse())
  expect(artifactMetadata({...job, request: {...request, fields: reordered}}).fingerprint).toBe(a.fingerprint)
  expect(artifactMetadata({...job, request: resolveRequest('muse', upload, {prompt: variant.prompt, seed: 2, size: '2K'})}).fingerprint).toBe(a.fingerprint)
  for (const changed of [{lossless: true}, {request: {...request, inputSha256: 'changed'}}, {request: {...request, prompt: 'new'}}, {request: {...request, fields: {...request.fields, size: '900x1600'}}}]) {
    expect(artifactMetadata({...job, ...changed}).fingerprint).not.toBe(a.fingerprint)
  }
  const qwen = (seed: number) => artifactMetadata({...job, modelId: 'qwen', seed, request: resolveRequest('qwen', upload, {prompt: variant.prompt, seed, size: '1K'})}).fingerprint
  expect(qwen(1)).not.toBe(qwen(2))
})

test('keeps one take per seed folder, excludes concurrent writers and archives what it replaces', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-seeds-'))
  const slot = {corpusId: 'demo', styleId: 'oil', modelId: 'muse', seed: 1, variant: {kind: 'style' as const, id: 'oil'}, fingerprint: sha256('test')}
  const seedDir = path.join(root, 'demo/oil/muse/1')
  try {
    await Bun.write(path.join(seedDir, 'demo_oil.msgpack'), 'failed attempt')
    await Bun.write(path.join(seedDir, 'notes.txt'), 'stray')
    const store = new ResultStore(root, 'run-a')
    const blocked = Promise.withResolvers<void>()
    const first = store.withSlot(slot, async stem => {
      await blocked.promise
      await Bun.write(stem + '.msgpack', 'new')
      return path.relative(root, stem).replaceAll('\\', '/')
    })
    await Bun.sleep(10)
    await expect(store.withSlot(slot, async () => 'second')).rejects.toMatchObject({code: 'EEXIST'})
    blocked.resolve()
    expect(await first).toBe('demo/oil/muse/1/demo_oil')
    expect(await readdir(seedDir)).toEqual(['demo_oil.msgpack'])
    expect(await Bun.file(path.join(seedDir, 'demo_oil.msgpack')).text()).toBe('new')
    const archived = path.join(root + '_superseded', 'run-a', 'demo/oil/muse/1')
    expect(store.archive).toBe(path.join(root + '_superseded', 'run-a'))
    expect((await readdir(archived)).sort()).toEqual(['demo_oil.msgpack', 'notes.txt'])
    expect(await Bun.file(path.join(archived, 'demo_oil.msgpack')).text()).toBe('failed attempt')
    expect(await store.withSlot({...slot, seed: 2}, async stem => path.basename(path.dirname(stem)))).toBe('2')
    expect(store.superseded).toBe(1)
  } finally {
    await rm(root, {recursive: true, force: true})
    await rm(root + '_superseded', {recursive: true, force: true})
  }
})

test.skipIf(!Bun.which('cjxl'))('generates, verifies, resumes and reports independent takes using only a local provider', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-generate-'))
  const png = await sharp({create: {width: 12, height: 12, channels: 3, background: 'red'}}).png().toBuffer()
  const prompts: string[] = []
  const uploads: string[] = []
  const server = Bun.serve({hostname: '127.0.0.1', port: 0, async fetch(req) {
    const form = await req.formData()
    const prompt = String(form.get('prompt'))
    prompts.push(prompt)
    uploads.push(sha256(await (form.get('image[]') as File).bytes()))
    if (prompt === 'fail') return new Response('unavailable', {status: 503})
    if (prompt === 'reject') return new Response('content policy violation', {status: 400})
    return Response.json({data: [{b64_json: png.toString('base64'), mime_type: 'image/png'}]})
  }})
  const previous = Bun.env.CLIPROXY_API_BASE_URL
  Bun.env.CLIPROXY_API_BASE_URL = server.url.href
  try {
    const image = path.join(root, 'inputs/demo.png')
    await Bun.write(image, png)
    const args = ['--only-model', 'muse', '--input-dir', 'inputs', '--lossless', '--concurrency', '2']
    const prompt = '  verbatim text\n'
    const batch = [...args, '--prompt', prompt, '--shots', '2']
    await generate([...batch, '--dry-run'], root)
    expect(prompts).toBeEmpty()
    expect((await generate(batch, root))?.generated).toBe(2)
    const dir = path.join(root, 'out/results/demo/prompt_custom/muse')
    const take = (seed: number, extension: string) => path.join(dir, String(seed), 'demo_prompt_custom.' + extension)
    expect((await readdir(dir)).sort()).toEqual(['1', '2'])
    expect((await readdir(path.join(dir, '1'))).sort()).toEqual(['demo_prompt_custom.jxl', 'demo_prompt_custom.msgpack'])
    const [header, trace] = decode(await Bun.file(take(1, 'msgpack')).bytes()) as [ReturnType<typeof artifactMetadata> & {outputSha256: string}, {input: {request: unknown; prompt: {text: string}}; result: {image: {data: Uint8Array}}}]
    expect(header.seed).toBe(1)
    expect(header).not.toHaveProperty('index')
    expect(header.request.prompt).toBe(prompt)
    expect(header.request.inputSha256).toBe(uploads[0])
    expect(header.outputSha256).toBe(sha256(await Bun.file(take(1, 'jxl')).bytes()))
    expect(trace.input.request).toEqual(header.request)
    expect(trace.input.prompt.text).toBe(prompt)
    expect(sha256(trace.result.image.data)).toBe(sha256(png))
    expect((await generate(batch, root))?.existing).toBe(2)
    expect(prompts).toEqual([prompt, prompt])
    await Bun.write(take(1, 'jxl'), 'corrupt')
    const repaired = await generate(batch, root)
    expect(repaired).toMatchObject({existing: 1, generated: 1, superseded: 1})
    expect(await Bun.file(path.join(repaired!.archive!, 'demo/prompt_custom/muse/1/demo_prompt_custom.jxl')).text()).toBe('corrupt')
    expect((await generate(batch, root))?.existing).toBe(2)
    await Bun.write(image, await sharp(png).negate().png().toBuffer())
    expect(await generate(batch, root)).toMatchObject({generated: 2, superseded: 2})
    expect((await generate([...args, '--prompt', 'fail', '--shots', '2'], root))?.failed).toBe(2)
    expect((await generate([...args, '--prompt', 'fail', '--resilient'], root))?.upstreamError).toBe(1)
    expect((await generate([...args, '--prompt', 'reject'], root))?.rejected).toBe(1)
    // The rejection replaced the failure of seed 1; outdated and failed takes stay reviewable in the archives.
    expect(await readdir(path.join(dir, '1'))).toEqual(['demo_prompt_custom.msgpack'])
    expect(await readdir(path.join(dir, '2'))).toEqual(['demo_prompt_custom.msgpack'])
    expect(await Array.fromAsync(new Bun.Glob('*/demo/prompt_custom/muse/*/demo_prompt_custom.jxl').scan(path.join(root, 'out/results_superseded')))).toHaveLength(5)
    const calls = prompts.length
    await Bun.write(path.join(root, 'inputs/zzz.png'), await sharp(png).resize(12, 5, {fit: 'fill'}).png().toBuffer())
    await expect(generate([...args, '--strict-crops'], root)).rejects.toThrow('Crop missing: zzz')
    expect(prompts).toHaveLength(calls) // Preflight caught the last input before spending a request on the first.
    await Bun.write(path.join(root, 'structured/item/meta.ts'), 'export default {}')
    await Bun.write(path.join(root, 'structured/item/image.jxl'), await encodeLosslessPng(png))
    const structured = ['--input-dir', 'structured', '--only-model', 'muse', '--lossless']
    expect((await generate(structured, root))?.generated).toBe(1)
    const [saved] = decode(await Bun.file(path.join(root, 'out/results/item/painting/muse/1/item_painting.msgpack')).bytes()) as [ReturnType<typeof artifactMetadata>, unknown]
    expect(saved.request.inputSha256).toBe(uploads.at(-1)!)
    expect(saved.request.mediaType).toBe('image/png')
    expect(await readdir(path.join(root, 'temp/cache/corpus/item'))).toEqual([expect.stringMatching(/^[a-f0-9]{64}\.jxl$/)])
    expect(await readdir(path.join(root, 'out'))).not.toContain('cache')
    expect((await generate(structured, root))?.existing).toBe(1)
    const sampled = [...args, '--only-image', 'demo', '--style', 'ps1', '--shots', '3']
    const sent = prompts.length
    expect((await generate(sampled, root))?.generated).toBe(3)
    const ps1 = await variantsFor(parseOptions(sampled))
    expect(prompts.slice(sent).sort()).toEqual([1, 2, 3].map(seed => ps1('painting', seed)[0]!.prompt).sort())
    expect((await generate(sampled, root))?.existing).toBe(3)
  } finally {
    if (previous === undefined) delete Bun.env.CLIPROXY_API_BASE_URL
    else Bun.env.CLIPROXY_API_BASE_URL = previous
    server.stop(true)
    await rm(root, {recursive: true, force: true})
  }
}, 60_000)

test.skipIf(!Bun.which('cjxl'))('sends exact prompts and prepared inputs through the OpenRouter image transport', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'paintify-transports-'))
  const webp = await sharp({create: {width: 12, height: 8, channels: 3, background: 'blue'}}).webp().toBuffer()
  const png = await sharp(webp).png().toBuffer()
  const received = new Map<string, {prompt: string; url: string}>()
  const server = Bun.serve({hostname: '127.0.0.1', port: 0, async fetch(req) {
    if (req.method === 'GET') return new Response(png, {headers: {'Content-Type': 'image/png'}})
    const body = await req.json() as {model: string; prompt: string; input_references: [{image_url: {url: string}}]}
    received.set(body.model, {prompt: body.prompt, url: body.input_references[0].image_url.url})
    // Nano Banana answers inline with a media type of its own, MAI and Qwen with a download URL.
    if (body.model === 'google/gemini-nano-banana-3') return Response.json({data: [{b64_json: png.toString('base64'), media_type: 'image/png'}]})
    return Response.json({data: [{url: new URL('/download.png', req.url).href}]})
  }})
  const env = {OPENROUTER_IMAGE_ENDPOINT: server.url.href + 'images', OPENROUTER_API_KEY: 'test'}
  const previous = Object.entries(env).map(([key, value]) => { const before = Bun.env[key]; Bun.env[key] = value; return [key, before] as const })
  try {
    await Bun.write(path.join(root, 'inputs/demo.webp'), webp)
    const prompt = '  line 1\nline 2  '
    const result = await generate(['--only-model', 'mai,gemini,qwen', '--input-dir', 'inputs', '--prompt', prompt, '--lossless'], root)
    expect(result?.generated).toBe(3)
    expect(received.get('microsoft/mai-image-2.6')).toEqual({prompt, url: 'data:image/png;base64,' + png.toString('base64')})
    for (const key of ['google/gemini-nano-banana-3', 'qwen/qwen-image-3-pro']) expect(received.get(key)).toEqual({prompt, url: 'data:image/webp;base64,' + webp.toString('base64')})
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete Bun.env[key]
      else Bun.env[key] = value
    }
    server.stop(true)
    await rm(root, {recursive: true, force: true})
  }
}, 60_000)
