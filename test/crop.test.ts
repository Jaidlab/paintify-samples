import type {Sample} from '#src/lib/crop/entries.ts'

import {expect, test} from 'bun:test'

import {aspectRatios, reverseRatio} from '#src/lib/crop/aspects.ts'
import {entryForFile} from '#src/lib/crop/entries.ts'
import {cropProblem, defaultPreset, edgePadding, maxRadius, moveBy, moveTo, overflows, rectangle, resizeBy, snapPreset} from '#src/lib/crop/geometry.ts'
import {PresetBook} from '#src/lib/crop/presets.ts'

const source = {
  width: 600,
  height: 400,
}
const square = {
  ...defaultPreset(),
  ratio: 1,
}

test('snaps only the normalized radius and center, preserving aspect and source mode', () => {
  const original = {ratio: 16 / 9, radius: 49.49, x: 24.5, y: 99.9}
  const snapped = snapPreset(original)
  expect(snapped).toEqual({ratio: original.ratio, radius: 49, x: 25, y: 100})
  expect(original.radius).toBe(49.49)
  expect(snapPreset(snapped)).toBe(snapped)
  expect(snapPreset({radius: 150.6, x: -0.8, y: 0.4})).toEqual({radius: 151, x: 0, y: 0})
  expect(snapPreset({radius: maxRadius + 1, x: 100.4, y: 50})).toEqual({radius: maxRadius, x: 100, y: 50})
})

test('dragging crosses the nearest percent of the image and snapped nudges advance a whole grid step', () => {
  const large = {width: 1600, height: 800}
  const start = {...square, x: 48, y: 7, radius: 50} // 16 pixels per horizontal percent
  expect(snapPreset(moveBy(large, start, 7.9, 0))).toEqual(start)
  expect(snapPreset(moveBy(large, start, 8.1, 0))).toEqual({...start, x: 49})
  expect(moveBy(large, start, 1, 0, 'percent')).toEqual({...start, x: 49})
  expect(moveBy(large, start, 0, -10, 'percent')).toEqual({...start, y: 0})
  // A crop that fills an axis still moves along it; the uncovered side repeats edge pixels.
  expect(moveBy(source, square, 10, 10, 'percent')).toEqual({...square, x: 60, y: 60})
})

test('corner drags resize around the fixed center and snap only the radius', () => {
  const start = {...square, radius: 40, x: 60, y: 80}
  expect(resizeBy(source, start, 0.9, 0.9, true)).toEqual(start)
  expect(resizeBy(source, start, 6.4, 6.4, true)).toEqual({...square, radius: 43, x: 60, y: 80})
  expect(resizeBy(source, start, 6.4, 6.4).radius).toBe(43.2)
})

test('reverses named, custom and source ratios as width divided by height', () => {
  expect(reverseRatio(16 / 9)).toBe(9 / 16)
  expect(reverseRatio(2 / 3)).toBe(3 / 2)
  for (const {ratio} of aspectRatios) expect(reverseRatio(reverseRatio(ratio))).toBe(ratio)
  expect(reverseRatio(2.5, source)).toBe(0.4)
  expect(reverseRatio(undefined, source)).toBe(2 / 3)
  expect(reverseRatio(undefined)).toBeUndefined()
  expect(reverseRatio(Number.MIN_VALUE)).toBeUndefined()
})

test('uses the source ratio by default and scales the short side relative to the short edge', () => {
  expect(rectangle(source, defaultPreset())).toEqual({...source, x: 0, y: 0})
  expect(rectangle(source, square)).toEqual({width: 400, height: 400, x: 100, y: 0})
  // The radius never depends on the ratio or where the crop would touch the bounds.
  const wide = {width: 1600, height: 900}
  expect(rectangle(wide, square)).toEqual({width: 900, height: 900, x: 350, y: 0})
  expect(rectangle(wide, {...square, ratio: 3 / 4})).toEqual({width: 900, height: 1200, x: 350, y: -150})
  expect(rectangle(wide, {...square, ratio: 16 / 9})).toEqual({...wide, x: 0, y: 0})
  expect(rectangle({width: 900, height: 1600}, {...square, ratio: 16 / 9})).toEqual({width: 1600, height: 900, x: -350, y: 350})
  const corner = {...square, radius: 50, x: 25, y: 100}
  expect(rectangle(source, corner)).toEqual({width: 200, height: 200, x: 50, y: 300})
  expect(rectangle({width: 1200, height: 800}, corner)).toEqual({width: 400, height: 400, x: 100, y: 600})
  expect(rectangle(source, {...corner, radius: 0})).toEqual({width: 0, height: 0, x: 0, y: 0})
  expect(rectangle(source, {...corner, radius: 0.1})).toEqual({width: 0, height: 0, x: 0, y: 0})
  // Never a negative zero, which JSON and strict equality would treat differently.
  expect(Object.is(rectangle({width: 2, height: 2}, {ratio: 1 / 2, radius: 50, x: 0, y: 50}).x, 0)).toBe(true)
})

test('detects overflow and plans NumPy-style edge padding around the covered region', () => {
  const portrait = {width: 203, height: 351}
  const box = rectangle(portrait, {...square, ratio: 16 / 9, y: 100})
  expect(box).toEqual({width: 361, height: 203, x: -79, y: 250})
  expect(overflows(portrait, box)).toBe(true)
  expect(edgePadding(portrait, box)).toEqual({region: {x: 0, y: 250, width: 203, height: 101}, left: 79, right: 79, top: 0, bottom: 102})
  const inside = rectangle(source, square)
  expect(overflows(source, inside)).toBe(false)
  expect(edgePadding(source, inside)).toEqual({region: inside, left: 0, right: 0, top: 0, bottom: 0})
  // Entirely outside: every pixel repeats the nearest corner.
  expect(edgePadding({width: 10, height: 10}, {x: 12, y: -8, width: 3, height: 3})).toEqual({region: {x: 9, y: 0, width: 1, height: 1}, left: 0, right: 2, top: 2, bottom: 0})
  expect(edgePadding({width: 10, height: 10}, {x: -5, y: 11, width: 3, height: 2})).toEqual({region: {x: 0, y: 9, width: 1, height: 1}, left: 2, right: 0, top: 0, bottom: 1})
})

test('flags empty crops and extreme ratios whose long side would exceed the padding limit', () => {
  expect(cropProblem(source, rectangle(source, square))).toBeUndefined()
  expect(cropProblem(source, rectangle(source, {...square, radius: maxRadius}))).toBeUndefined()
  expect(cropProblem(source, rectangle(source, {...square, radius: 0.1}))).toBe('empty')
  // The radius sizes the short side, so a sliver ratio makes the long side explode.
  const sliver = rectangle(source, {...square, ratio: 1e-9})
  expect([sliver.width, sliver.height]).toEqual([400, 4e11])
  expect(cropProblem(source, sliver)).toBe('oversized')
  expect(cropProblem(source, {x: 0, y: 0, width: 2400, height: 1})).toBeUndefined()
  expect(cropProblem(source, {x: 0, y: 0, width: 2401, height: 1})).toBe('oversized')
})

test('moves the center and keeps it on the image', () => {
  expect(moveTo(source, square, 175, 20)).toEqual({...square, x: 62.5, y: 55})
  expect(rectangle(source, moveTo(source, square, 175, 20))).toEqual({width: 400, height: 400, x: 175, y: 20})
  expect(moveTo(source, square, -1000, 20).x).toBe(0)
  expect(moveTo(source, square, 1000, 20).x).toBe(100)
})

test('the dragged corner follows the pointer along the ratio and the center never moves', () => {
  const start = {...square, radius: 50}
  expect(rectangle(source, start)).toEqual({x: 200, y: 100, width: 200, height: 200})
  for (const [delta, size] of [[-50, 100], [50, 300], [100, 400]] as const) {
    const box = rectangle(source, resizeBy(source, start, delta, delta))
    expect(box).toEqual({x: 300 - size / 2, y: 200 - size / 2, width: size, height: size})
    expect([box.x + box.width, box.y + box.height]).toEqual([400 + delta, 300 + delta])
  }
  expect(resizeBy(source, start, 10_000, 10_000).radius).toBe(maxRadius)
  expect(resizeBy(source, start, -10_000, -10_000).radius).toBe(0)
})

test('maps generated filenames to corpus entries without inventing entries or losing dotted names', () => {
  const samples = ['corpus/pet', 'corpus/pet.cat', 'corpus/hey_guys'].map(key => ({
    key,
    url: '',
    filename: '',
  }) satisfies Sample)
  expect(entryForFile('hey_guys.muse.painting.jxl', samples)).toBe('corpus/hey_guys')
  expect(entryForFile('PET.CAT.imagine.oil.deep+blue.JXL', samples)).toBe('corpus/pet.cat')
  expect(entryForFile('pet.png', samples)).toBe('corpus/pet')
  expect(entryForFile('pet.muse.3d.jxl', samples, 'corpus/pet.cat')).toBe('corpus/pet')
  expect(entryForFile('other.name.WEBP', samples)).toBe('')
  expect(entryForFile('image.jxl', samples)).toBe('')
})

test('round-trips a named library and fills in default options', () => {
  const book = PresetBook.parse('{"input/pet":{"wide":{"ratio":2,"radius":150,"y":10},"full":{}}}')
  expect(book.get('input/pet', 'wide')).toEqual({
    ratio: 2,
    radius: 150,
    x: 50,
    y: 10,
  })
  expect(book.get('input/pet', 'full')).toEqual(defaultPreset())
  book.merge(PresetBook.parse('{"input/pet":{"wide":{"radius":90}},"corpus/pet":{"detail":{"x":0}}}'))
  expect(book.get('input/pet', 'wide')).toEqual({
    ...defaultPreset(),
    radius: 90,
  })
  expect(book.names('input/pet')).toEqual(['wide', 'full'])
  expect(PresetBook.parse(JSON.stringify(book)).toJSON()).toEqual(book.toJSON())
  book.remove('corpus/pet', 'detail')
  expect(book.keys()).toEqual(['input/pet'])
})

test('rejects malformed imports and former options instead of reinterpreting them', () => {
  for (const values of ['null', '[]', '{"a":[]}', '{"a":{"x":null}}', '{"a":{"x":{"x":101}}}', '{"a":{"x":{"radius":-1}}}', `{"a":{"x":{"radius":${maxRadius + 1}}}}`, '{"a":{"x":{"ratio":0}}}', '{"a":{"x":{"ratio":1e400}}}', '{"a":{"x":{"width":200}}}', '{"a":{"x":{"radius":"50"}}}', '{"a":{"x":{"constructor":1}}}']) {
    expect(() => PresetBook.parse(values)).toThrow()
  }
  // Converting the former size and travel-relative position needs the reference image, so they fail loudly.
  for (const values of ['{"a":{"x":{"size":50}}}', '{"a":{"x":{"position":85}}}']) {
    expect(() => PresetBook.parse(values)).toThrow('former crop rules')
  }
  const book = PresetBook.parse('{"__proto__":{"constructor":{"radius":0}}}')
  expect(book.get('__proto__', 'constructor')?.radius).toBe(0)
  expect(PresetBook.parse(JSON.stringify(book)).keys()).toEqual(['__proto__'])
})
