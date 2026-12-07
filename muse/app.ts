import type {MuseCatalog, MuseRow, MuseShot} from '../src/lib/muse/catalog.ts'

import {decodeImage} from '../crop/decode.ts'
import {button, element, input, select} from '../crop/dom.ts'
import {originalUrl, referenceThumbUrl, shotUrl, thumbUrl} from '../src/lib/muse/catalog.ts'
import {cycleShot} from '../src/lib/muse/cycle.ts'
import {visibilityLists} from '../src/lib/muse/visibility.ts'
import {Filmstrip} from './Filmstrip.ts'
import {ReviewBook} from './ReviewBook.ts'
import {VisibilityPicker} from './VisibilityPicker.ts'

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  return node
}
const styleName = (id: string) => id.replaceAll('_', ' ').replace(/\b(cgi|svg|3d)\b/gi, part => part.toUpperCase())
const amount = (n: number) => n === 1 ? '1 shot' : `${n} shots`
const book = new ReviewBook()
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
type Stack = {row: MuseRow; style: string; shots: MuseShot[]; key: string; tile?: HTMLButtonElement}
const stackFor = (row: MuseRow, style: string, tile?: HTMLButtonElement): Stack => ({row, style, tile, shots: row.cells[style]!, key: JSON.stringify([row.id, style])})
const visible: Stack[] = []
let catalog: MuseCatalog
let visibility: VisibilityPicker
let enabledStyles: string[] = []
let all: MuseShot[] = []
let active: Stack | undefined
let presented: {stack: Stack; index: number} | undefined
let index = 0
let controller: AbortController | undefined
let spaceHeld = false
let pointerHeld = false

function progress() {
  element('progress').textContent = `${all.filter(shot => book.seen.has(shot.hash)).length} / ${all.length} reviewed in this browser`
  const finished = !visible.some(stack => stack.shots.some(shot => !book.seen.has(shot.hash)))
  button('start-unseen').disabled = button('next-unseen').disabled = finished
}

function label(stack: Stack) {
  if (!stack.tile) return // An unlocked viewer can reach a column hidden by the matrix filter.
  const seen = stack.shots.filter(shot => book.seen.has(shot.hash)).length
  const total = stack.shots.length
  const done = seen === total
  stack.tile.classList.toggle('done', done)
  stack.tile.querySelector('span')!.textContent = (done ? '✓ ' : seen ? `${seen}/` : '') + total
  stack.tile.title = `${stack.row.title} · ${styleName(stack.style)} · ${seen} of ${amount(total)} reviewed`
  stack.tile.setAttribute('aria-label', stack.tile.title)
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
  visible.length = 0
  const columns = styleFilter.value ? [styleFilter.value] : enabledStyles
  const headings = make('tr')
  for (const name of ['Corpus item', ...columns.map(styleName)]) {
    const th = make('th', name)
    th.scope = 'col'
    headings.append(th)
  }
  element('columns').replaceChildren(headings)
  const query = search.value.toLowerCase().trim()
  const fragment = document.createDocumentFragment()
  for (const row of catalog.rows) {
    if (!columns.length) break
    if (!visibility.isVisible('items', row.id)) continue
    if (!`${row.title} ${row.id}`.toLowerCase().includes(query)) continue
    const tr = make('tr')
    const heading = make('th', row.title)
    heading.scope = 'row'
    heading.append(make('small', amount(columns.reduce((sum, style) => sum + (row.cells[style]?.length ?? 0), 0))))
    tr.append(heading)
    for (const style of columns) {
      const td = make('td')
      const shots = row.cells[style]
      if (shots?.length) {
        const tile = make('button')
        const stack = stackFor(row, style, tile)
        visible.push(stack)
        tile.className = 'tile'
        tile.append(image(thumbUrl(shots[0]!), 'cover'), image(referenceThumbUrl(shots[0]!), 'ref'), make('span'))
        label(stack)
        tile.onclick = () => openStack(stack)
        td.append(tile)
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
  if (!columns.length) message = 'No styles are visible. Open Styles to show columns.'
  else if (!catalog.rows.some(row => visibility.isVisible('items', row.id))) message = 'No items are visible. Open Items to show rows.'
  else if (!fragment.childElementCount) message = 'No visible corpus items match your search.'
  element('message').textContent = message
  element('message').hidden = Boolean(fragment.childElementCount)
  element('rows').replaceChildren(fragment)
  progress()
  sheet.scrollTo(0, 0)
}

function refreshVisibility() {
  enabledStyles = catalog.styles.filter(style => visibility.isVisible('styles', style))
  const previous = styleFilter.value
  styleFilter.replaceChildren(new Option('All styles', ''), ...enabledStyles.map(style => new Option(styleName(style), style)))
  if (enabledStyles.includes(previous)) styleFilter.value = previous
  renderSheet()
}

function compare() {
  stage.classList.toggle('comparing', Boolean(active) && (spaceHeld || pointerHeld))
  sheet.classList.toggle('comparing', !active && spaceHeld)
}
function release() {
  spaceHeld = pointerHeld = false
  compare()
}

function describeShot(stack: Stack, shot: MuseShot) {
  element('subject').textContent = stack.row.title
  element('variant').textContent = `Muse / ${styleName(stack.style)}`
  const ref = originalUrl(shot)
  const compareText = shot.fallback ? 'Current corpus input' : 'Original input'
  const refLabel = () => { element('compare-label').textContent = original.complete && !original.naturalWidth ? 'Original unavailable' : compareText }
  original.onload = original.onerror = refLabel
  if (original.getAttribute('src') !== ref) original.src = ref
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
      book.record(stack.key, shot)
      label(stack)
      progress()
    } finally { bitmap.close() }
  } catch (error) {
    if (!signal.aborted) notice.textContent = `Could not display shot ${index + 1}: ${error instanceof Error ? error.message : error}`
  } finally {
    if (!signal.aborted) stage.ariaBusy = 'false'
  }
}

function updateFilmstrip() {
  const stack = presented?.stack ?? active
  if (stack) filmstrip.update(stack.row, lockStyle.checked ? [stack.style] : enabledStyles, stack.style, presented?.index ?? index, Boolean(presented))
}

function updateCycleControls() {
  if (!active) return
  const {row, style, shots} = active
  picker.disabled = shots.length === 1
  const canCross = !lockStyle.checked && enabledStyles.some(column => column !== style && row.cells[column]?.length)
  button('prev').disabled = button('next').disabled = picker.disabled && !canCross
}

function openStack(stack: Stack, position = book.position(stack.key, stack.shots)) {
  if (!viewer.open) release()
  active = stack
  picker.replaceChildren(...stack.shots.map((_, i) => new Option(`Shot ${i + 1} / ${stack.shots.length}`)))
  updateCycleControls()
  if (!viewer.open) viewer.showModal()
  void show(position)
}

function jumpToShot(row: MuseRow, style: string, position: number) {
  if (active?.row === row && active.style === style) {
    if (position !== index || stage.ariaBusy === 'false' && element('notice').textContent) void show(position)
  } else {
    const stack = visible.find(item => item.row === row && item.style === style) ?? stackFor(row, style)
    openStack(stack, position)
  }
}

function cycle(direction: -1 | 1) {
  if (!active) return
  const {row, style} = active
  const next = cycleShot(row, enabledStyles, style, index, direction, lockStyle.checked)
  if (next.index !== index || next.style !== style) jumpToShot(row, next.style, next.index)
}

/** Finish the current stack, then walk the filtered matrix in reading order. */
function nextUnseen() {
  const activeCell = active ? visible.indexOf(active) : 0
  const start = activeCell < 0 ? Math.max(0, visible.findIndex(stack => stack.row === active?.row)) : activeCell
  for (let offset = 0; offset < visible.length; offset++) {
    const stack = visible[(start + offset) % visible.length]!
    const first = stack === active ? index + 1 : 0
    for (let step = 0; step < stack.shots.length; step++) {
      const position = (first + step) % stack.shots.length
      if (!book.seen.has(stack.shots[position]!.hash)) {
        if (stack === active) void show(position)
        else openStack(stack, position)
        return
      }
    }
  }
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
button('start-unseen').onclick = button('next-unseen').onclick = nextUnseen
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
  if (visibility?.open || event.ctrlKey || event.altKey || event.metaKey || event.target === search || event.target === styleFilter) return
  if (event.code === 'Space') {
    if (event.target === lockStyle) return
    event.preventDefault()
    spaceHeld = true
    compare()
  } else if (active && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
    event.preventDefault()
    cycle(event.key === 'ArrowRight' ? 1 : -1)
  } else if (active && event.key.toLowerCase() === 'n' && !event.repeat) {
    event.preventDefault()
    nextUnseen()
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
  catalog = await response.json() as MuseCatalog
  all = catalog.rows.flatMap(row => Object.values(row.cells).flat())
  element('inventory').textContent = `${catalog.rows.length} items × ${catalog.styles.length} styles`
  visibility = new VisibilityPicker(visibilityLists(catalog, styleName), refreshVisibility)
  styleFilter.onchange = search.oninput = renderSheet
  refreshVisibility()
} catch (error) {
  element('inventory').textContent = 'Catalog unavailable'
  element('message').textContent = `Could not open the contact sheet: ${error instanceof Error ? error.message : error}`
}
