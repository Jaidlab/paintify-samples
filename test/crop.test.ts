import type {Sample} from '#src/lib/crop/entries.ts'

import {expect, test} from 'bun:test'

import {aspectRatios, reverseRatio} from '#src/lib/crop/aspects.ts'
import {entryForFile} from '#src/lib/crop/entries.ts'
import {defaultPreset, moveBy, moveTo, rectangle, resizeBy, snapPreset} from '#src/lib/crop/geometry.ts'
import {PresetBook} from '#src/lib/crop/presets.ts'

const source = {
  width: 600,
  height: 400,
}
const square = {
  ...defaultPreset(),
  ratio: 100,
}

test('snaps only the normalized size and position, preserving aspect and source mode', () => {
  const original = {ratio: 16 / 9 * 100, size: 49.49, x: 24.5, y: 99.9}
  const snapped = snapPreset(original)
  expect(snapped).toEqual({ratio: original.ratio, size: 49, x: 25, y: 100})
  expect(original.size).toBe(49.49)
  expect(snapPreset(snapped)).toBe(snapped)
  expect(snapPreset({size: 100.4, x: -0.8, y: 0.4})).toEqual({size: 100, x: 0, y: 0})
})

test('dragging crosses the nearest percent of travel and snapped nudges advance a whole grid step', () => {
  const large = {width: 1600, height: 800}
  const start = {...square, x: 48, y: 7, size: 50} // 1200 pixels of horizontal travel
  expect(snapPreset(moveBy(large, start, 5.9, 0))).toEqual(start)
  expect(snapPreset(moveBy(large, start, 6.1, 0))).toEqual({...start, x: 49})
  expect(moveBy(large, start, 1, 0, 'percent')).toEqual({...start, x: 49})
  expect(moveBy(large, start, 0, -10, 'percent')).toEqual({...start, y: 0})
  expect(moveBy(source, square, 10, 10, 'percent')).toEqual({...square, x: 60}) // locked Y
})

test('corner drags snap size before solving for the nearest anchored integer position', () => {
  const start = {...square, size: 40, x: 60, y: 80}
  expect(resizeBy(source, start, 1.6, 1.6, true)).toEqual(start)
  expect(resizeBy(source, start, 6.4, 6.4, true)).toEqual({...square, size: 42, x: 61, y: 83})
  expect(resizeBy(source, start, 6.4, 6.4).size).toBe(41.6)
})

test('reverses named, custom and source aspect ratios in normal-crop units', () => {
  expect(reverseRatio(16 / 9 * 100)).toBe(9 / 16 * 100)
  expect(reverseRatio(2 / 3 * 100)).toBe(150)
  for (const {ratio} of aspectRatios) expect(reverseRatio(reverseRatio(ratio))).toBe(ratio)
  expect(reverseRatio(250, source)).toBe(40)
  expect(reverseRatio(undefined, source)).toBe(2 / 3 * 100)
  expect(reverseRatio(undefined)).toBeUndefined()
  expect(reverseRatio(Number.MIN_VALUE)).toBeUndefined()
})

test('uses the source ratio by default and fits the largest rectangle before scaling', () => {
  expect(rectangle(source, defaultPreset())).toEqual({
    ...source,
    x: 0,
    y: 0,
  })
  expect(rectangle(source, square)).toEqual({
    width: 400,
    height: 400,
    x: 100,
    y: 0,
  })
  const preset = {
    ...square,
    size: 50,
    x: 25,
    y: 100,
  }
  expect(rectangle(source, preset)).toEqual({
    width: 200,
    height: 200,
    x: 100,
    y: 200,
  })
  expect(rectangle({
    width: 1200,
    height: 800,
  }, preset)).toEqual({
    width: 400,
    height: 400,
    x: 200,
    y: 400,
  })
  expect(rectangle(source, {
    ...preset,
    size: 0,
  })).toEqual({
    width: 0,
    height: 0,
    x: 0,
    y: 0,
  })
})
test('moves relative to available travel and retains position on a locked axis', () => {
  expect(moveTo(source, square, 175, 20)).toEqual({
    ...square,
    x: 87.5,
    y: 50,
  })
  expect(moveTo(source, square, -200, 20).x).toBe(0)
  expect(moveTo(source, square, 1000, 20).x).toBe(100)
  const portrait = {
    width: 203,
    height: 351,
  }
  const wide = {
    ...square,
    ratio: 16 / 9 * 100,
    y: 100,
  }
  expect(rectangle(portrait, wide)).toEqual({
    width: 203,
    height: 114,
    x: 0,
    y: 237,
  })
  expect(rectangle(portrait, moveTo(portrait, wide, 99, 1)).y).toBe(1)
})
test('corner resizing follows the ratio and stops at the image edge without moving the anchor', () => {
  const start = {
    ...square,
    size: 50,
  }
  expect(rectangle(source, start)).toEqual({
    x: 200,
    y: 100,
    width: 200,
    height: 200,
  })
  for (const [delta, size] of [[-50, 150], [50, 250], [1000, 300]] as const) {
    expect(rectangle(source, resizeBy(source, start, delta, delta))).toEqual({
      x: 200,
      y: 100,
      width: size,
      height: size,
    })
  }
})
test('maps generated filenames to entries without losing dotted names or conflating collections', () => {
  const samples = ['input/pet', 'corpus/pet', 'input/pet.cat', 'input/hey_guys'].map(key => ({
    key,
    url: '',
    filename: '',
  }) satisfies Sample)
  expect(entryForFile('hey_guys.muse.painting.jxl', samples)).toBe('input/hey_guys')
  expect(entryForFile('PET.CAT.imagine.oil.deep+blue.JXL', samples)).toBe('input/pet.cat')
  expect(entryForFile('pet.png', samples)).toBe('')
  expect(entryForFile('pet.muse.3d.jxl', samples, 'corpus/pet')).toBe('corpus/pet')
  expect(entryForFile('pet.png', samples, 'input/hey_guys')).toBe('')
  expect(entryForFile('other.name.WEBP', samples)).toBe('local/other.name')
})
test('round-trips a named library and expands normal-crop position fallbacks', () => {
  const book = PresetBook.parse('{"input/pet":{"wide":{"ratio":200,"position":85,"y":10},"full":{}}}')
  expect(book.get('input/pet', 'wide')).toEqual({
    ratio: 200,
    size: 100,
    x: 85,
    y: 10,
  })
  expect(book.get('input/pet', 'full')).toEqual(defaultPreset())
  book.merge(PresetBook.parse('{"input/pet":{"wide":{"size":90}},"corpus/pet":{"detail":{"x":0}}}'))
  expect(book.get('input/pet', 'wide')).toEqual({
    ...defaultPreset(),
    size: 90,
  })
  expect(book.names('input/pet')).toEqual(['wide', 'full'])
  expect(PresetBook.parse(JSON.stringify(book)).toJSON()).toEqual(book.toJSON())
  book.remove('corpus/pet', 'detail')
  expect(book.keys()).toEqual(['input/pet'])
})
test('rejects malformed imports instead of saving pixel coordinates or invalid percentages', () => {
  for (const values of ['null', '[]', '{"a":[]}', '{"a":{"x":null}}', '{"a":{"x":{"x":101}}}', '{"a":{"x":{"size":-1}}}', '{"a":{"x":{"ratio":0}}}', '{"a":{"x":{"ratio":1e400}}}', '{"a":{"x":{"width":200}}}', '{"a":{"x":{"size":"50"}}}']) {
    expect(() => PresetBook.parse(values)).toThrow()
  }
  const book = PresetBook.parse('{"__proto__":{"constructor":{"size":0}}}')
  expect(book.get('__proto__', 'constructor')?.size).toBe(0)
  expect(PresetBook.parse(JSON.stringify(book)).keys()).toEqual(['__proto__'])
})
