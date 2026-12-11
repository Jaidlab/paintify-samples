import type {ReviewCatalog, ReviewRow} from './catalog.ts'

export function indexModel(model: ReviewCatalog['models'][number]) {
  return {...model, byItem: new Map(model.rows.map(row => [row.id, row])), shots: model.rows.flatMap(row => Object.values(row.cells).flat())}
}

export type IndexedModel = ReturnType<typeof indexModel>
export type SheetItem = Pick<ReviewRow, 'id' | 'title' | 'thumbnail'>

export function stackAt<T extends IndexedModel>(model: T, item: string, style: string) {
  const row = model.byItem.get(item)
  const shots = row?.cells[style]
  if (row && shots?.length) return {model, row, style, shots, key: JSON.stringify([item, style])}
}

type Stack<T extends IndexedModel> = ReturnType<typeof stackAt<T>>
/** `position` pins every cell of a shot row to one take. */
type SheetRow<T extends IndexedModel> = {label: string; modelId?: string; thumbnail?: string; position?: number; cells: Stack<T>[]}

/** Drop rows and columns without a single saved shot; sparse cells inside the remaining grid stay. */
function prune<T extends IndexedModel>(columns: string[], rows: SheetRow<T>[], positions?: number[]) {
  const keep = columns.map((_, i) => rows.some(row => row.cells[i]))
  return {
    columns: columns.filter((_, i) => keep[i]),
    rows: rows.filter(row => row.cells.some(Boolean)).map(row => ({...row, cells: row.cells.filter((_, i) => keep[i])})),
    ...positions ? {positions: positions.filter((_, i) => keep[i])} : {},
  }
}

/** One slot per take, up to the longest stack: an aligned take or nothing. */
function unroll<T extends IndexedModel>(stacks: Stack<T>[]) {
  const takes = stacks.reduce((max, stack) => Math.max(max, stack?.shots.length ?? 0), 0)
  return Array.from({length: takes}, (_, position) => stacks.map(stack => stack?.shots[position] ? stack : undefined))
}

/**
 * Use the effective selections, including item search. Only an item, style or model with a saved shot among the others counts, so an axis the data narrows to one value pivots like one a filter narrows. Two of the three narrowed to one value leave a single free axis, and the takes unroll across the other. Resolve every cell to its owning stack, independent of the displayed axes.
 * `positions` pins every cell of a shot column to one take.
 */
export function planSheet<T extends IndexedModel>(selectedModels: T[], selectedStyles: string[], selectedItems: SheetItem[]) {
  const has = (model: T, item: SheetItem, style: string) => Boolean(model.byItem.get(item.id)?.cells[style]?.length)
  const models = selectedModels.filter(model => selectedItems.some(item => selectedStyles.some(style => has(model, item, style))))
  const items = selectedItems.filter(item => models.some(model => selectedStyles.some(style => has(model, item, style))))
  const styles = selectedStyles.filter(style => models.some(model => items.some(item => has(model, item, style))))
  const item = items.length === 1 ? items[0] : undefined
  const style = styles.length === 1 ? styles[0] : undefined
  const model = models.length === 1 ? models[0] : undefined
  const rows: SheetRow<T>[] = []
  const plan = (rowAxis: 'item' | 'style' | 'shot', columnAxis: 'model' | 'style' | 'shot', columns: string[], positions?: number[]) => ({rowAxis, columnAxis, item, style, models, ...prune(columns, rows, positions)} as const)
  const modelIds = models.map(model => model.id)
  if (!models.length) return plan('item', 'style', [])
  if (item && style !== undefined) {
    unroll(models.map(model => stackAt(model, item.id, style))).forEach((cells, position) => rows.push({label: `Shot ${position + 1}`, position, cells}))
    return plan('shot', 'model', modelIds)
  }
  if (model && (item || style !== undefined)) {
    const lines = item ? styles.map(id => ({label: id, stack: stackAt(model, item.id, id)})) : items.map(row => ({label: row.title, thumbnail: row.thumbnail, stack: stackAt(model, row.id, style!)}))
    const takes = unroll(lines.map(line => line.stack))
    for (const [index, {stack, ...line}] of lines.entries()) rows.push({...line, cells: takes.map(cells => cells[index])})
    return plan(item ? 'style' : 'item', 'shot', takes.map((_, position) => `Shot ${position + 1}`), takes.map((_, position) => position))
  }
  if (item) {
    for (const id of styles) rows.push({label: id, cells: models.map(model => stackAt(model, item.id, id))})
    return plan('style', 'model', modelIds)
  }
  if (style !== undefined) {
    for (const row of items) rows.push({label: row.title, thumbnail: row.thumbnail, cells: models.map(model => stackAt(model, row.id, style))})
    return plan('item', 'model', modelIds)
  }
  for (const row of items) for (const model of models) rows.push({label: row.title, thumbnail: row.thumbnail, modelId: model.id, cells: styles.map(id => stackAt(model, row.id, id))})
  return plan('item', 'style', styles)
}
