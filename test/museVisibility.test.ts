import {expect, test} from 'bun:test'

import type {ModelMatrix} from '../src/lib/review/catalog.ts'
import {indexModel} from '../src/lib/review/sheet.ts'
import {visibilityLists, VisibilitySelection} from '../src/lib/review/visibility.ts'

const shot = {hash: 'hash', original: 'original', source: 'source'}
const catalog: ModelMatrix = {
  styles: ['oil', 'painting', 'abstract'],
  rows: [
    {id: 'missing', title: 'Missing', cells: {}},
    {id: 'empty', title: 'Empty', thumbnail: 'thumbs/empty.jxl', cells: {abstract: []}},
    {id: 'one', title: 'One', cells: {oil: [], painting: [shot]}},
  ],
}
const {items, styles} = visibilityLists([indexModel({...catalog, id: 'muse'})], id => id)

test('only item choices have previews, independently of shot availability', () => {
  expect(items.find(choice => choice.id === 'empty')).toMatchObject({thumbnail: 'thumbs/empty.jxl', hasShots: false})
  expect(items.find(choice => choice.id === 'missing')?.thumbnail).toBeUndefined()
  expect(styles.every(choice => !choice.thumbnail)).toBe(true)
})

test('only rows and columns containing saved shots are checked by default', () => {
  const rows = new VisibilitySelection(items)
  const columns = new VisibilitySelection(styles)
  expect(items.map(({id}) => rows.isVisible(id))).toEqual([false, false, true])
  expect(styles.map(({id}) => columns.isVisible(id))).toEqual([false, true, false])
})

test('legacy exclusions and manual inclusions survive reload without freezing untouched defaults', () => {
  const before = new VisibilitySelection(items, ['one'])
  expect(before.isVisible('one')).toBe(false)
  expect(before.isVisible('empty')).toBe(false)
  before.setVisible('empty', true)
  const updated = items.map(choice => ({...choice, hasShots: choice.id !== 'empty'}))
  const after = new VisibilitySelection(updated, JSON.parse(JSON.stringify(before)))
  expect(after.isVisible('one')).toBe(false) // Explicitly hidden in v1.
  expect(after.isVisible('empty')).toBe(true) // Explicitly shown despite still being empty.
  expect(after.isVisible('missing')).toBe(true) // Now has its first shot.
})
