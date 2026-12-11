import {expect, test} from 'bun:test'

import type {ReviewRow, ReviewShot} from '../src/lib/review/catalog.ts'
import {cycleShot} from '../src/lib/review/cycle.ts'

const shot: ReviewShot = {hash: 'hash', source: 'source', original: 'original'}
const row: ReviewRow = {id: 'item', title: 'Item', cells: {c: [shot], a: [shot, shot], empty: [], d: [shot, shot]}}
const styles = ['a', 'missing', 'c', 'empty', 'd']

test('locked cycling wraps within the current style', () => {
  expect(cycleShot(row, styles, 'a', 1, 1, true)).toEqual({style: 'a', index: 0})
  expect(cycleShot(row, styles, 'd', 0, -1, true)).toEqual({style: 'd', index: 1})
  expect(cycleShot(row, styles, 'c', 0, 1, true)).toEqual({style: 'c', index: 0})
})

test('unlocked cycling visits every shot in catalog order, skipping empty styles and wrapping both ways', () => {
  const ring = [{style: 'a', index: 0}, {style: 'a', index: 1}, {style: 'c', index: 0}, {style: 'd', index: 0}, {style: 'd', index: 1}]
  for (const [i, {style, index}] of ring.entries()) {
    expect(cycleShot(row, styles, style, index, 1, false)).toEqual(ring[(i + 1) % ring.length])
    expect(cycleShot(row, styles, style, index, -1, false)).toEqual(ring.at(i - 1)!)
  }
})

test('unlocking an item with just one populated style still wraps within that style', () => {
  const sparse = {...row, cells: {a: [shot, shot]}}
  expect(cycleShot(sparse, styles, 'a', 1, 1, false)).toEqual({style: 'a', index: 0})
  expect(cycleShot(sparse, styles, 'a', 0, -1, false)).toEqual({style: 'a', index: 1})
})
