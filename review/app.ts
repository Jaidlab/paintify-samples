import type {ReviewCatalog, ReviewRow, ReviewShot} from '../src/lib/review/catalog.ts'

import {decodeImage} from '../crop/decode.ts'
import {button, element, input, select} from '../crop/dom.ts'
import {originalUrl, referenceThumbUrl, shotUrl, thumbUrl} from '../src/lib/review/catalog.ts'
import {cycleShot} from '../src/lib/review/cycle.ts'
import {indexModel, planSheet, stackAt, type SheetItem} from '../src/lib/review/sheet.ts'
import {populatedChoices, visibilityLists} from '../src/lib/review/visibility.ts'
import {Filmstrip} from './Filmstrip.ts'
import {ReviewBook} from './ReviewBook.ts'
import {VisibilityPicker} from './VisibilityPicker.ts'
import {itemPreview} from './itemPreview.ts'

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  return node
}
const styleName = (id: string) => id.replaceAll('_', ' ').replace(/\b(cgi|svg|3d)\b/gi, part => part.toUpperCase())
const amount = (n: number) => n === 1 ? '1 shot' : `${n} shots`
const stackModel = select('stack-model')
const viewer = element<HTMLDialogElement>('viewer')
const stage = button('stage')
const canvas = element<HTMLCanvasElement>('art')
const original = element<HTMLImageElement>('original')
const comparison = button('compare')
const picker = select('shot')
const lockStyle = input('lock-style')
const lockStyleKey = 'paintify.muse-review.lock-style'
try { lockStyle.checked = localStorage.getItem(lockStyleKey) !== 'false' } catch { /* Use the default when storage is unavailable. */ }
const styleFilter = select('style')
const search = input('search')
const sheet = element('sheet')
const filmstrip = new Filmstrip(element('filmstrip'), styleName, jumpToShot)
type ReviewModel = ReturnType<typeof indexModel> & {book: ReviewBook}
type Stack = NonNullable<ReturnType<typeof stackAt<ReviewModel>>>
let matrices: ReviewModel[]
let enabledModels: ReviewModel[] = []
let availableItems: SheetItem[] = []
let populated: ReturnType<typeof populatedChoices>
let layout: ReturnType<typeof planSheet<ReviewModel>>
let searchMatches = 0
let outDir: string | undefined
let visibility: VisibilityPicker
let availableStyles: string[] = []
let enabledStyles: string[] = []
let active: Stack | undefined
let presented: {stack: Stack; index: number} | undefined
let index = 0
let controller: AbortController | undefined
let spaceHeld = false
let pointerHeld = false

/** A stack tile shows its size; a tile in the shot view shows its position. */
function tile(stack: Stack, position?: number) {
  const tile = make('button')
  const cover = stack.shots[position ?? 0]!
  tile.className = 'tile'
  tile.append(image(thumbUrl(cover), 'cover'))
  if (cover.original) tile.append(image(referenceThumbUrl(cover), 'ref'))
  tile.append(make('span', String(position === undefined ? stack.shots.length : position + 1)))
  const detail = position === undefined ? amount(stack.shots.length) : `Shot ${position + 1}`
  tile.title = `${stack.row.title} · ${stack.model.id} · ${styleName(stack.style)} · ${detail}`
  tile.setAttribute('aria-label', tile.title)
  tile.onclick = () => openStack(stack, position)
  return tile
}

function image(url: string, kind: string) {
  const img = make('img')
  img.className = kind
  img.loading = 'lazy'
  img.decoding = 'async'
  img.alt = ''
  img.src = url
  return img
}

function renderSheet() {
  const {rowAxis, columnAxis, columns, rows, item, style, models} = layout
  const positions = 'positions' in layout ? layout.positions : undefined
  // A cell shows its whole stack unless its row or column pins it to one take.
  const positionAt = (row: (typeof rows)[number], column: number) => row.position ?? positions?.[column]
  const axes = {item: 'Corpus item', style: 'Style', model: 'Model', shot: 'Shot'} as const
  const dimension = (count: number, axis: keyof typeof axes) => `${count} ${axis}${count === 1 ? '' : 's'}`
  const grouped = columnAxis === 'style' && models.length > 1
  const context = [item?.title, style && styleName(style), columnAxis === 'model' ? undefined : models.map(m => m.id).join(', ')].filter(Boolean).join(' / ')
  const rowTitle = grouped ? 'Corpus item / model' : axes[rowAxis]
  // Count each take once, even where unrolled takes repeat a stack across rows or columns.
  const cellShots = (row: (typeof rows)[number]) => row.cells.flatMap((stack, column) => {
    const position = positionAt(row, column)
    return !stack ? [] : position === undefined ? stack.shots : [stack.shots[position]!]
  })
  const shots = new Set(rows.flatMap(cellShots)).size
  element('inventory').textContent = [context, `${grouped ? `${rows.length} item/model rows` : dimension(rows.length, rowAxis)} × ${dimension(columns.length, columnAxis)}`].filter(Boolean).join(' · ')
  element('shot-count').textContent = amount(shots)
  element('sheet-caption').textContent = `${rowTitle} by ${axes[columnAxis].toLowerCase()}${context ? ' for ' + context : ''}. Open a thumbnail to review.`
  const headings = make('tr')
  const corner = make('th')
  corner.scope = 'col'
  const axisLabel = make('div')
  axisLabel.className = 'row-label'
  if (item && rowAxis !== 'item') axisLabel.append(itemPreview(item.thumbnail))
  axisLabel.append(rowTitle)
  corner.append(axisLabel)
  headings.append(corner)
  for (const id of columns) {
    const th = make('th', columnAxis === 'style' ? styleName(id) : id)
    th.scope = 'col'
    headings.append(th)
  }
  element('columns').replaceChildren(headings)
  const fragment = document.createDocumentFragment()
  for (const row of rows) {
    const tr = make('tr')
    const heading = make('th')
    heading.scope = 'row'
    const rowLabel = make('div')
    rowLabel.className = 'row-label'
    const caption = make('span', rowAxis === 'style' ? styleName(row.label) : row.label)
    const count = cellShots(row).length
    caption.append(make('small', grouped && row.modelId ? `${row.modelId} · ${amount(count)}` : amount(count)))
    if (rowAxis === 'item') rowLabel.append(itemPreview(row.thumbnail))
    rowLabel.append(caption)
    heading.append(rowLabel)
    tr.append(heading)
    for (const [column, stack] of row.cells.entries()) {
      const td = make('td')
      if (stack) {
        td.append(tile(stack, positionAt(row, column)))
      } else {
        td.textContent = '–'
        td.className = 'empty'
        td.title = 'No saved shots'
      }
      tr.append(td)
    }
    fragment.append(tr)
  }
  let message = ''
  if (!enabledModels.length) message = 'No models are visible. Open Models to select models.'
  else if (!enabledStyles.length) message = 'No styles are visible. Open Styles to select styles.'
  else if (!availableItems.some(row => visibility.isVisible('items', row.id))) message = 'No items are visible. Open Items to select items.'
  else if (!searchMatches) message = 'No visible corpus items match your search.'
  else if (!rows.length) message = context ? `No saved shots for ${context}.` : 'No saved shots for the visible selection.'
  element('message').textContent = message
  element('message').hidden = Boolean(fragment.childElementCount)
  element('rows').replaceChildren(fragment)
  sheet.scrollTo(0, 0)
}

function updateLayout() {
  const styles = styleFilter.value ? [styleFilter.value] : enabledStyles
  const query = search.value.toLowerCase().trim()
  const items = availableItems.filter(row => visibility.isVisible('items', row.id) && `${row.title} ${row.id}`.toLowerCase().includes(query))
  searchMatches = items.length
  layout = planSheet(enabledModels, styles, items)
  renderSheet()
}

function selectStyle() {
  const style = styleFilter.value || (enabledStyles.length === 1 ? enabledStyles[0] : undefined)
  visibility.setDefaults('items', style ? populated.byStyle.get(style) ?? new Set() : populated.items)
  updateLayout()
}

function refreshVisibility() {
  enabledModels = matrices.filter(model => visibility.isVisible('models', model.id))
  populated = populatedChoices(enabledModels)
  visibility.setDefaults('styles', new Set(populated.byStyle.keys()))
  enabledStyles = availableStyles.filter(style => visibility.isVisible('styles', style))
  const previous = styleFilter.value
  styleFilter.replaceChildren(new Option('All styles', ''), ...enabledStyles.map(style => new Option(styleName(style), style)))
  if (enabledStyles.includes(previous)) styleFilter.value = previous
  selectStyle()
}

function compare() {
  stage.classList.toggle('comparing', Boolean(active) && !comparison.disabled && (spaceHeld || pointerHeld))
  sheet.classList.toggle('comparing', !active && spaceHeld)
}
function release() {
  spaceHeld = pointerHeld = false
  compare()
}

function describeShot(stack: Stack, shot: ReviewShot) {
  element('subject').textContent = stack.row.title
  element('variant').textContent = `${stack.model.id} / ${styleName(stack.style)}`
  const ref = originalUrl(shot)
  const compareText = shot.fallback ? 'Current corpus input' : 'Original input'
  const refLabel = () => { element('compare-label').textContent = original.complete && !original.naturalWidth ? 'Original unavailable' : compareText }
  original.onload = original.onerror = refLabel
  comparison.disabled = !shot.original
  comparison.title = shot.original ? compareText : 'Original unavailable for this archived shot'
  if (!shot.original) original.removeAttribute('src')
  else if (original.getAttribute('src') !== ref) original.src = ref
  compare()
  refLabel()
  const file = element<HTMLAnchorElement>('file')
  file.href = shotUrl(shot)
  file.download = shot.source.split('/').at(-1)!
  element('source').textContent = shot.source
}

async function show(position: number) {
  const stack = active
  if (!stack) return
  controller?.abort()
  controller = new AbortController()
  const {signal} = controller
  index = (position + stack.shots.length) % stack.shots.length
  picker.selectedIndex = index
  const shot = stack.shots[index]!
  const notice = element('notice')
  stage.ariaBusy = 'true'
  notice.textContent = presented ? '' : 'Loading shot…'
  if (!presented) {
    describeShot(stack, shot)
    updateFilmstrip()
  }
  try {
    const response = await fetch(shotUrl(shot), {signal})
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const bitmap = await decodeImage(await response.blob(), signal)
    try {
      if (signal.aborted) return
      // Never clear the presented frame during fetch or decode. Resize and swap in one paint.
      if (canvas.width !== bitmap.width) canvas.width = bitmap.width
      if (canvas.height !== bitmap.height) canvas.height = bitmap.height
      canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(bitmap)
      if (presented) describeShot(stack, shot)
      presented = {stack, index}
      updateFilmstrip()
      notice.textContent = ''
      stack.model.book.record(stack.key, shot)
    } finally { bitmap.close() }
  } catch (error) {
    if (!signal.aborted) notice.textContent = `Could not display shot ${index + 1}: ${error instanceof Error ? error.message : error}`
  } finally {
    if (!signal.aborted) stage.ariaBusy = 'false'
  }
}

function updateFilmstrip() {
  const stack = presented?.stack ?? active
  if (stack) filmstrip.update(stack.row, lockStyle.checked ? [stack.style] : cycleStyles(stack.style), stack.style, presented?.index ?? index, Boolean(presented))
}

// Model comparison may intentionally open a stack whose column is hidden on the other model’s sheet.
function cycleStyles(current: string) { return enabledStyles.includes(current) ? enabledStyles : [current, ...enabledStyles] }

function updateCycleControls() {
  if (!active) return
  const {row, style, shots} = active
  picker.disabled = shots.length === 1
  const canCross = !lockStyle.checked && enabledStyles.some(column => column !== style && row.cells[column]?.length)
  button('prev').disabled = button('next').disabled = picker.disabled && !canCross
}

function openStack(stack: Stack, position = stack.model.book.position(stack.key, stack.shots)) {
  if (!viewer.open) release()
  active = stack
  const choices = enabledModels.map(matrix => {
    const count = matrix.byItem.get(stack.row.id)?.cells[stack.style]?.length ?? 0
    const option = new Option(`${matrix.id} (${count})`, matrix.id)
    option.disabled = !count
    return option
  })
  stackModel.replaceChildren(...choices)
  stackModel.value = stack.model.id
  stackModel.disabled = choices.filter(option => !option.disabled).length < 2
  picker.replaceChildren(...stack.shots.map((_, i) => new Option(`Shot ${i + 1} / ${stack.shots.length}`)))
  updateCycleControls()
  if (!viewer.open) viewer.showModal()
  void show(position)
}

function jumpToShot(row: ReviewRow, style: string, position: number) {
  if (active?.row === row && active.style === style) {
    if (position !== index || stage.ariaBusy === 'false' && element('notice').textContent) void show(position)
  } else {
    const model = active?.row === row ? active.model : presented?.stack.model
    if (!model) return
    const stack = stackAt(model, row.id, style)
    if (stack) openStack(stack, position)
  }
}

/** Copy the displayed shot’s file path on the build machine. */
async function copyPath() {
  const shot = presented ? presented.stack.shots[presented.index] : active?.shots[index]
  if (!shot || !outDir) return
  const source = element('source')
  try {
    await navigator.clipboard.writeText(`${outDir}/${shot.source}`)
    source.classList.remove('copied')
    void source.offsetWidth // Restart the flash on repeated copies.
    source.classList.add('copied')
  } catch (error) {
    element('notice').textContent = `Could not copy the path: ${error instanceof Error ? error.message : error}`
  }
}

function cycle(direction: -1 | 1) {
  if (!active) return
  const {row, style} = active
  const next = cycleShot(row, cycleStyles(style), style, index, direction, lockStyle.checked)
  if (next.index !== index || next.style !== style) jumpToShot(row, next.style, next.index)
}

viewer.onclose = () => {
  controller?.abort()
  active = undefined
  presented = undefined
  filmstrip.clear()
  release()
  canvas.width = canvas.height = 1
}
button('close').onclick = () => viewer.close()
button('prev').onclick = () => cycle(-1)
button('next').onclick = stage.onclick = () => { if (!spaceHeld && !pointerHeld) cycle(1) }
picker.onchange = () => void show(picker.selectedIndex)
lockStyle.onchange = () => {
  updateCycleControls()
  updateFilmstrip()
  try { localStorage.setItem(lockStyleKey, String(lockStyle.checked)) } catch { /* Keep the preference for this tab. */ }
}
// After a pointer click, Space should still compare; when tabbed to, the checkbox uses native Space activation.
lockStyle.onclick = event => { if (event.detail) stage.focus({preventScroll: true}) }
comparison.onpointerdown = event => {
  if (event.button !== 0) return
  comparison.setPointerCapture(event.pointerId)
  pointerHeld = true
  compare()
}
comparison.onlostpointercapture = () => { pointerHeld = false; compare() }
window.addEventListener('keydown', event => {
  if (visibility?.open || event.ctrlKey || event.altKey || event.metaKey || event.target === search || event.target instanceof HTMLSelectElement) return
  if (event.code === 'Space') {
    if (event.target === lockStyle) return
    event.preventDefault()
    spaceHeld = true
    compare()
  } else if (active && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
    event.preventDefault()
    cycle(event.key === 'ArrowRight' ? 1 : -1)
  } else if (active && event.key.toLowerCase() === 'c' && !event.shiftKey && !event.repeat) {
    event.preventDefault()
    void copyPath()
  }
})
window.addEventListener('keyup', event => {
  if (event.code !== 'Space' || !spaceHeld) return
  event.preventDefault()
  spaceHeld = false
  compare()
})
addEventListener('blur', release)
document.addEventListener('visibilitychange', () => { if (document.hidden) release() })

try {
  const response = await fetch('catalog.json')
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const catalog = await response.json() as ReviewCatalog
  const {models} = catalog
  outDir = catalog.outDir
  matrices = models.map(indexModel).map(model => ({...model, book: new ReviewBook(model.id)}))
  const lists = visibilityLists(matrices, styleName)
  availableStyles = lists.styles.map(({id}) => id)
  availableItems = lists.items.map(({id, label: title, thumbnail}) => ({id, title, thumbnail}))
  const legacyDefault = matrices.toSorted((a, b) => b.shots.length - a.shots.length)[0]
  visibility = new VisibilityPicker(lists, refreshVisibility, legacyDefault?.id)
  stackModel.onchange = () => {
    if (!active) return
    const {row: previous, style} = active
    controller?.abort()
    presented = undefined
    filmstrip.clear()
    canvas.width = canvas.height = 1
    release()
    const model = enabledModels[stackModel.selectedIndex]!
    const stack = stackAt(model, previous.id, style)
    if (stack) openStack(stack, Math.min(index, stack.shots.length - 1))
  }
  styleFilter.onchange = selectStyle
  search.oninput = updateLayout
  refreshVisibility()
} catch (error) {
  element('inventory').textContent = 'Catalog unavailable'
  element('message').textContent = `Could not load the catalog: ${error instanceof Error ? error.message : error}`
}
