import {expect, test} from 'bun:test'

import {aspectRatios, formatRatio} from '#src/lib/crop/aspects.ts'
import {defaultPreset} from '#src/lib/crop/geometry.ts'
import {formatLibrary, formatPreset} from '#src/lib/crop/presetCode.ts'
import {readLibrary} from '#src/lib/crop/readLibrary.ts'

test('writes aspect choices and their reverses as division, without freezing source mode', () => {
  for (const {width, height, ratio, reverse} of aspectRatios) {
    expect(formatRatio(ratio)).toBe(`${width} / ${height} * 100`)
    expect(formatRatio(reverse)).toBe(`${height} / ${width} * 100`)
  }
  expect(formatPreset(defaultPreset())).toBe('{size: 100, x: 50, y: 50}')
  expect(formatPreset({ratio: 4 / 3 * 100, size: 78.25, x: 0, y: 100})).toBe('{ratio: 4 / 3 * 100, size: 78.25, x: 0, y: 100}')
  expect(formatRatio(185)).toBe('37 / 20 * 100')
  expect(formatRatio(731 / 539 * 100)).toBe('731 / 539 * 100')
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
  expect(nativeLibrary).toEqual(library)
  expect((await readLibrary(code)).toJSON()).toEqual(library)
})

test('imports old JSON backups and hand-formatted exported modules through the same schema', async () => {
  const legacy = await readLibrary('\uFEFF {"input/pet":{"wide":{"ratio":150,"position":35}}}')
  const module = await readLibrary(`// Saved framing\nexport default { 'input/pet': {wide: {ratio: (3 / 2) * 100, position: 35,},},};`)
  expect(module.toJSON()).toEqual(legacy.toJSON())
  expect(module.get('input/pet', 'wide')).toEqual({ratio: 150, size: 100, x: 35, y: 35})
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
