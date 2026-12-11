import {expect, test} from 'bun:test'
import {indexModel, planSheet} from '../src/lib/review/sheet.ts'
import {populatedChoices, visibilityLists, VisibilitySelection} from '../src/lib/review/visibility.ts'

const shot = (source: string) => ({hash: 'shared-bytes', source})
const left = indexModel({id: 'left', styles: ['oil', 'painting'], rows: [
  {id: 'a', title: 'A', cells: {oil: [shot('left/a/oil')], painting: [shot('left/a/painting')]}},
  {id: 'b', title: 'B', cells: {}},
]})
const right = indexModel({id: 'right', styles: ['oil'], rows: [
  {id: 'b', title: 'B', cells: {oil: [shot('right/b/1'), shot('right/b/2')]}},
  {id: 'a', title: 'A', cells: {}},
]})
const empty = indexModel({id: 'empty', styles: [], rows: []})
const wide = indexModel({id: 'wide', styles: ['oil', 'watercolor'], rows: [
  {id: 'a', title: 'A', cells: {oil: [1, 2, 3].map(n => shot(`wide/a/oil/${n}`)), watercolor: [shot('wide/a/watercolor/1')]}},
  {id: 'b', title: 'B', cells: {oil: [shot('wide/b/oil/1')]}},
]})
const models = [left, empty, right]

test('one visible style compares models by corpus ID, not their row order', () => {
  const sheet = planSheet(models, ['oil'], left.rows)
  expect([sheet.rowAxis, sheet.columnAxis]).toEqual(['item', 'model'])
  expect(sheet.columns).toEqual(['left', 'right'])
  expect(sheet.rows.map(r => [r.label, r.cells.map(s => s?.shots.length ?? 0)])).toEqual([['A', [1, 0]], ['B', [0, 2]]])
  const populatedItems = populatedChoices(models).byStyle.get('oil')
  const items = new VisibilitySelection(visibilityLists([left], id => id).items)
  expect(items.isVisible('b')).toBe(false)
  expect(items.isVisible('b', populatedItems)).toBe(true)
  items.setVisible('b', false)
  expect(items.isVisible('b', populatedItems)).toBe(false)
})

test('multiple items and styles retain style columns and one row per item and model with shots', () => {
  const sheet = planSheet([left, right], ['painting', 'oil'], left.rows)
  expect([sheet.rowAxis, sheet.columnAxis]).toEqual(['item', 'style'])
  expect(sheet.columns).toEqual(['painting', 'oil'])
  expect(sheet.rows[0]!.cells.map(s => s?.shots[0]?.source)).toEqual(['left/a/painting', 'left/a/oil'])
  expect(sheet.rows.map(r => [r.label, r.modelId])).toEqual([['A', 'left'], ['B', 'right']])
  expect(sheet.rows[1]!.cells.map(s => s?.shots.length ?? 0)).toEqual([0, 2])
})

test('one effective item pivots to styles by models', () => {
  const sheet = planSheet(models, ['painting', 'oil'], [left.byItem.get('a')!])
  expect([sheet.rowAxis, sheet.columnAxis]).toEqual(['style', 'shot'])
  const both = planSheet([left, wide], ['painting', 'oil'], [left.byItem.get('a')!])
  expect([both.rowAxis, both.columnAxis]).toEqual(['style', 'model'])
  expect(both.columns).toEqual(['left', 'wide'])
  expect(both.rows.map(r => [r.label, r.cells.map(s => s?.shots.length ?? 0)])).toEqual([['painting', [1, 0]], ['oil', [1, 3]]])
})

test('styles and models without shots for the selection narrow the axes like filters do', () => {
  // Painting has no shot of B and only the right model has one of its oil, which leaves one stack to unroll.
  const sheet = planSheet(models, ['painting', 'oil'], [left.byItem.get('b')!])
  expect([sheet.rowAxis, sheet.columnAxis]).toEqual(['shot', 'model'])
  expect(sheet.models).toEqual([right])
  expect(sheet.rows.map(r => [r.label, r.cells.map(s => s?.shots[r.position!]?.source ?? null)])).toEqual([['Shot 1', ['right/b/1']], ['Shot 2', ['right/b/2']]])
})

test('one item and one model unroll the takes of each style across shot columns', () => {
  const sheet = planSheet([wide], ['painting', 'oil', 'watercolor'], [wide.byItem.get('a')!])
  expect([sheet.rowAxis, sheet.columnAxis]).toEqual(['style', 'shot'])
  expect(sheet.columns).toEqual(['Shot 1', 'Shot 2', 'Shot 3'])
  expect(sheet.positions).toEqual([0, 1, 2])
  expect(sheet.rows.map(r => [r.label, r.cells.map((s, i) => s?.shots[sheet.positions![i]!]?.source ?? null)])).toEqual([
    ['oil', ['wide/a/oil/1', 'wide/a/oil/2', 'wide/a/oil/3']],
    ['watercolor', ['wide/a/watercolor/1', null, null]],
  ])
  expect(sheet.rows[0]!.cells[2]).toBe(sheet.rows[0]!.cells[0])
})

test('one style and one model unroll the takes of each item across shot columns', () => {
  const sheet = planSheet([wide, empty], ['oil'], [...wide.rows, {id: 'c', title: 'C'}])
  expect([sheet.rowAxis, sheet.columnAxis]).toEqual(['item', 'shot'])
  expect(sheet.columns).toEqual(['Shot 1', 'Shot 2', 'Shot 3'])
  expect(sheet.rows.map(r => [r.label, r.cells.filter(Boolean).length])).toEqual([['A', 3], ['B', 1]])
})

test('a column empty in every row disappears even when other rows remain', () => {
  const sheet = planSheet([left, right], ['painting', 'oil', 'watercolor'], left.rows)
  expect(sheet.columns).toEqual(['painting', 'oil'])
  expect(sheet.rows.every(row => row.cells.length === sheet.columns.length)).toBe(true)
})

test('one item and style align individual shot positions without duplicating shorter stacks', () => {
  const short = indexModel({id: 'short', styles: ['oil'], rows: [{id: 'b', title: 'B', cells: {oil: [shot('short/b')]}}]})
  const sheet = planSheet([short, ...models], ['oil'], [left.byItem.get('b')!])
  expect([sheet.rowAxis, sheet.columnAxis]).toEqual(['shot', 'model'])
  expect(sheet.columns).toEqual(['short', 'right'])
  expect(sheet.rows.map(r => [r.label, r.cells.map(s => s?.shots[r.position!]?.source ?? null)])).toEqual([
    ['Shot 1', ['short/b', 'right/b/1']], ['Shot 2', [null, 'right/b/2']],
  ])
  expect(sheet.rows[1]!.cells[1]).toBe(sheet.rows[0]!.cells[1])
})

test('no styles, no matching items or an empty focused stack does not invent a row', () => {
  expect(planSheet(models, [], left.rows).rows).toEqual([])
  expect(planSheet(models, [], left.rows.slice(0, 1)).columns).toEqual([])
  expect(planSheet(models, ['oil'], []).rows).toEqual([])
  expect(planSheet(models, ['painting'], [left.byItem.get('b')!]).rows).toEqual([])
  for (const styles of [['oil'], ['oil', 'painting']]) for (const items of [left.rows, left.rows.slice(0, 1)]) {
    expect(planSheet([], styles, items)).toMatchObject({rows: [], columns: []})
  }
})

test('empty models are opt-in, explicit choices persist and untouched models follow new shots', () => {
  const choices = visibilityLists(models, id => id).models
  const selection = new VisibilitySelection(choices)
  expect(models.filter(m => selection.isVisible(m.id))).toEqual([left, right])
  selection.setVisible(left.id, false)
  selection.setVisible(empty.id, true)
  const restored = new VisibilitySelection(choices, JSON.parse(JSON.stringify(selection)))
  const checked = models.filter(m => restored.isVisible(m.id))
  expect(checked).toEqual([empty, right])
  // A checked model without shots stays selectable but never adds an empty column.
  expect(planSheet(checked, ['oil'], left.rows).columns).toEqual(['right'])
  const populated = populatedChoices(checked)
  expect([...populated.items]).toEqual(['b'])
  expect([...populated.byStyle.keys()]).toEqual(['oil'])
  const added = new VisibilitySelection([...choices, {id: 'new', label: 'New', hasShots: true}], restored.toJSON())
  expect(added.isVisible('new')).toBe(true)
  expect(added.isVisible(left.id)).toBe(false)
})
