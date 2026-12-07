import {expect, test} from 'bun:test'

import type {MuseCatalog} from '../src/lib/muse/catalog.ts'
import {visibilityLists, VisibilitySelection} from '../src/lib/muse/visibility.ts'

const shot = {hash: 'hash', original: 'original', source: 'source'}
const catalog: MuseCatalog = {
  styles: ['oil', 'painting', 'abstract'],
  rows: [
    {id: 'missing', title: 'Missing', cells: {}},
    {id: 'empty', title: 'Empty', cells: {abstract: []}},
    {id: 'one', title: 'One', cells: {oil: [], painting: [shot]}},
  ],
}
const {items, styles} = visibilityLists(catalog, id => id)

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
