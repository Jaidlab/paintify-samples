import {expect, test} from 'bun:test'

import {aspectRatios, formatRatio} from '#src/lib/crop/aspects.ts'
import {defaultPreset} from '#src/lib/crop/geometry.ts'
import {formatLibrary, formatPreset, omitSourceRatio} from '#src/lib/crop/presetCode.ts'
import {PresetBook} from '#src/lib/crop/presets.ts'
import {readLibrary} from '#src/lib/crop/readLibrary.ts'

test('writes aspect choices and their reverses as division, without freezing source mode', () => {
  for (const {width, height, ratio, reverse} of aspectRatios) {
    expect(formatRatio(ratio)).toBe(width === height ? '1' : `${width} / ${height}`)
    expect(formatRatio(reverse)).toBe(width === height ? '1' : `${height} / ${width}`)
  }
  expect(formatPreset(defaultPreset())).toBe('{}')
  expect(formatPreset({ratio: 4 / 3, size: 78.25, x: 0, y: 100})).toBe('{ratio: 4 / 3, size: 78.25, x: 0, y: 100}')
  expect(formatRatio(1.85)).toBe('37 / 20')
  expect(formatRatio(731 / 539)).toBe('731 / 539')
})

test('writes only non-default options, preserving zeroes and fractional edits', () => {
  const defaults = defaultPreset()
  expect(formatPreset({...defaults, size: 0})).toBe('{size: 0}')
  expect(formatPreset({...defaults, x: 0})).toBe('{x: 0}')
  expect(formatPreset({...defaults, y: 49.9999})).toBe('{y: 49.9999}')
  expect(formatPreset({...defaults, ratio: 1})).toBe('{ratio: 1}')
  expect(formatPreset(omitSourceRatio({...defaults, ratio: 1}, {width: 800, height: 800}))).toBe('{}')
  expect(formatPreset({...defaults, ratio: 16 / 9, size: 80, y: 20})).toBe('{ratio: 16 / 9, size: 80, y: 20}')
})

test('omits exactly matching source ratios in generated options without changing the saved framing', () => {
  const square = {ratio: 1, size: 78.25, x: 23, y: 62}
  const landscape = {width: 800, height: 600}
  expect(formatPreset(omitSourceRatio(square, {width: 960, height: 960}))).toBe('{size: 78.25, x: 23, y: 62}')
  expect(formatPreset(omitSourceRatio(square, landscape))).toBe('{ratio: 1, size: 78.25, x: 23, y: 62}')
  expect(omitSourceRatio(square)).toBe(square)
  expect(omitSourceRatio({...square, ratio: 4 / 3}, landscape)).not.toHaveProperty('ratio')
  const near = {...square, ratio: 1.33333}
  expect(omitSourceRatio(near, landscape)).toBe(near)
})

test('a generated ES module and its data-only import reproduce exactly the same named presets', async () => {
  const ratios = [undefined, ...aspectRatios.map(a => a.ratio), 133.33, 400 / 3, 170.75, 177.54321, Math.PI * 100, 1e-20, Number.EPSILON, Number.MIN_VALUE, Number.MAX_VALUE]
  const names = ['__proto__', 'constructor', 'default', 'detail', 'crop "one"\n(it’s mine)', 'a/b', '${text}', 'a\\b', 'trailing newline\n']
  const presets = Object.fromEntries(ratios.map((ratio, i) => [names[i] ?? `ratio-${i}`, {...defaultPreset(), ...(ratio === undefined ? {} : {ratio})}]))
  const library = Object.fromEntries(['input/hey_guys', '__proto__', '日本語 🎨'].map(key => [key, presets]))
  const code = formatLibrary(library)
  expect(code).toContain('export default {')
  expect(code).toContain('["__proto__"]:')
  // Only test code generated from our fixtures with the native runtime; uploaded modules are never executed by the app.
  const {default: nativeLibrary} = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
  expect(Object.hasOwn(nativeLibrary, '__proto__')).toBe(true)
  expect(nativeLibrary['input/hey_guys']['__proto__']).toEqual({})
  expect(PresetBook.fromData(nativeLibrary).toJSON()).toEqual(library)
  expect((await readLibrary(code, async () => { throw new Error('Units are already declared.') })).toJSON()).toEqual(library)
})

test('imports old JSON backups and hand-formatted exported modules through the same schema', async () => {
  const legacy = await readLibrary('\uFEFF {"input/pet":{"wide":{"ratio":150,"position":35}}}')
  const module = await readLibrary(`// Saved framing\nexport default { 'input/pet': {wide: {ratio: 3 / 2, position: 35,},},};`)
  expect(module.toJSON()).toEqual(legacy.toJSON())
  expect(module.get('input/pet', 'wide')).toEqual({ratio: 1.5, size: 100, x: 35, y: 35})
})

test('uses the selected import units for unmarked JS, never the magnitude of the ratio', async () => {
  const js = 'export default {pet: {landscape: {ratio: 4 / 3 * 100}, narrow: {ratio: 1 / 2}, full: {size: 72.75}}}'
  const previous = await readLibrary(js, async () => 'percent')
  const current = await readLibrary(js, async () => 'aspect')
  expect(previous.get('pet', 'landscape')?.ratio).toBe(4 / 3)
  expect(current.get('pet', 'landscape')?.ratio).toBe(4 / 3 * 100)
  expect(previous.get('pet', 'narrow')?.ratio).toBe(0.005)
  expect(current.get('pet', 'narrow')?.ratio).toBe(0.5)
  expect(previous.get('pet', 'full')).toEqual({size: 72.75, x: 50, y: 50})
})

test('rejects non-data JavaScript, invalid numbers and out-of-schema options', async () => {
  for (const code of [
    'const ratio = 100; export default {sample: {wide: {ratio}}}',
    'export default {sample: {wide: {ratio: Math.round(99.9)}}}',
    'export default {get sample() { return {} }}',
    'export default {...otherPresets}',
    'export default {[entryName]: {wide: {}}}',
    'export default {}; 123;',
    'export default {sample: {wide: {ratio: 1 / 0}}}',
    'export default {sample: {wide: {ratio: "4 / 3 * 100"}}}',
    'export default {sample: {wide: {y: -1}}}',
    'export default {sample: {wide: {width: 42}}}',
    'export default {"__proto__": {wide: {}}}',
  ]) await expect(readLibrary(code)).rejects.toThrow()
})
