import {expect, test} from 'bun:test'

import {aspectRatios, formatRatio} from '#src/lib/crop/aspects.ts'
import {defaultPreset} from '#src/lib/crop/geometry.ts'
import {formatLibrary, formatPreset, libraryHeader, omitSourceRatio} from '#src/lib/crop/presetCode.ts'
import {PresetBook} from '#src/lib/crop/presets.ts'
import {readLibrary} from '#src/lib/crop/readLibrary.ts'

test('writes aspect choices and their reverses as division, without freezing source mode', () => {
  for (const {width, height, ratio, reverse} of aspectRatios) {
    expect(formatRatio(ratio)).toBe(width === height ? '1' : `${width} / ${height}`)
    expect(formatRatio(reverse)).toBe(width === height ? '1' : `${height} / ${width}`)
  }
  expect(formatPreset(defaultPreset())).toBe('{}')
  expect(formatPreset({ratio: 4 / 3, radius: 78.25, x: 0, y: 100})).toBe('{ratio: 4 / 3, radius: 78.25, x: 0, y: 100}')
  expect(formatRatio(1.85)).toBe('37 / 20')
  expect(formatRatio(731 / 539)).toBe('731 / 539')
})

test('writes only non-default options, preserving zeroes and fractional edits', () => {
  const defaults = defaultPreset()
  expect(formatPreset({...defaults, radius: 0})).toBe('{radius: 0}')
  expect(formatPreset({...defaults, radius: 150})).toBe('{radius: 150}')
  expect(formatPreset({...defaults, x: 0})).toBe('{x: 0}')
  expect(formatPreset({...defaults, y: 49.9999})).toBe('{y: 49.9999}')
  expect(formatPreset({...defaults, ratio: 1})).toBe('{ratio: 1}')
  expect(formatPreset(omitSourceRatio({...defaults, ratio: 1}, {width: 800, height: 800}))).toBe('{}')
  expect(formatPreset({...defaults, ratio: 16 / 9, radius: 80, y: 20})).toBe('{ratio: 16 / 9, radius: 80, y: 20}')
})

test('omits exactly matching source ratios in generated options without changing the saved framing', () => {
  const square = {ratio: 1, radius: 78.25, x: 23, y: 62}
  const landscape = {width: 800, height: 600}
  expect(formatPreset(omitSourceRatio(square, {width: 960, height: 960}))).toBe('{radius: 78.25, x: 23, y: 62}')
  expect(formatPreset(omitSourceRatio(square, landscape))).toBe('{ratio: 1, radius: 78.25, x: 23, y: 62}')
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
  expect((await readLibrary(code)).toJSON()).toEqual(library)
})

test('imports hand-formatted modules with the current header through the same schema', async () => {
  const module = await readLibrary(`\uFEFF ${libraryHeader}\n// Saved framing\nexport default { 'input/pet': {wide: {ratio: 3 / 2, radius: 150, x: 35,},},};`)
  expect(module.get('input/pet', 'wide')).toEqual({ratio: 1.5, radius: 150, x: 35, y: 50})
})

test('refuses libraries with the former crop rules instead of reading their x/y as centers', async () => {
  for (const code of [
    '{"input/pet":{"wide":{"ratio":150,"position":35}}}',
    '// paintify-crops: ratio = width / height\nexport default {pet: {corner: {ratio: 1, x: 0, y: 100}}}',
    'export default {pet: {corner: {ratio: 1, x: 0, y: 100}}}',
  ]) await expect(readLibrary(code)).rejects.toThrow('Older libraries need to be framed again')
  await expect(readLibrary(`${libraryHeader}\nexport default {pet: {wide: {size: 72.75}}}`)).rejects.toThrow('former crop rules')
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
    'export default {sample: {wide: {radius: 401}}}',
    'export default {sample: {wide: {width: 42}}}',
    'export default {"__proto__": {wide: {}}}',
  ]) await expect(readLibrary(`${libraryHeader}\n${code}`)).rejects.toThrow()
})
