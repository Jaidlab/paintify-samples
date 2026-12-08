import type {Candidate, Catalog, ComparisonEntry, ImageAsset, VerdictStatus} from './types.ts'
import type {ReviewChoice} from './ReviewStore.ts'

import {ComparisonStage} from './ComparisonStage.ts'
import {ReviewStore} from './ReviewStore.ts'

const get = <T extends HTMLElement>(id: string) => {
  const element = document.getElementById(id)
  if (!element) throw new Error('Missing interface element: ' + id)
  return element as T
}

const el = {
  search: get<HTMLInputElement>('search'),
  filter: get<HTMLSelectElement>('filter'),
  list: get<HTMLElement>('entry-list'),
  listCount: get<HTMLElement>('list-count'),
  inventory: get<HTMLElement>('inventory'),
  progress: get<HTMLElement>('progress'),
  export: get<HTMLButtonElement>('export'),
  import: get<HTMLButtonElement>('import'),
  importFile: get<HTMLInputElement>('import-file'),
  previous: get<HTMLButtonElement>('previous'),
  next: get<HTMLButtonElement>('next'),
  subject: get<HTMLElement>('subject'),
  entryId: get<HTMLElement>('entry-id'),
  verdict: get<HTMLElement>('verdict'),
  summary: get<HTMLElement>('summary'),
  candidateSelect: get<HTMLSelectElement>('candidate-select'),
  candidateSelectLabel: get<HTMLElement>('candidate-select-label'),
  side: get<HTMLButtonElement>('mode-side'),
  wipe: get<HTMLButtonElement>('mode-wipe'),
  toggle: get<HTMLButtonElement>('mode-toggle'),
  original: get<HTMLButtonElement>('view-original'),
  crop: get<HTMLButtonElement>('view-crop'),
  fit: get<HTMLButtonElement>('fit'),
  actual: get<HTMLButtonElement>('actual'),
  zoomOut: get<HTMLButtonElement>('zoom-out'),
  zoomIn: get<HTMLButtonElement>('zoom-in'),
  zoomValue: get<HTMLElement>('zoom-value'),
  background: get<HTMLSelectElement>('background'),
  pixelated: get<HTMLInputElement>('pixelated'),
  currentMeta: get<HTMLElement>('current-meta'),
  candidateMeta: get<HTMLElement>('candidate-meta'),
  match: get<HTMLElement>('match-note'),
  provenance: get<HTMLElement>('provenance'),
  sources: get<HTMLElement>('source-links'),
  keep: get<HTMLButtonElement>('choice-keep'),
  candidate: get<HTMLButtonElement>('choice-candidate'),
  revisit: get<HTMLButtonElement>('choice-revisit'),
  clear: get<HTMLButtonElement>('choice-clear'),
  note: get<HTMLTextAreaElement>('review-note'),
  saveState: get<HTMLElement>('save-state'),
  position: get<HTMLElement>('entry-position'),
  message: get<HTMLElement>('message'),
  browse: get<HTMLButtonElement>('browse-toggle'),
}

const statusLabels: Record<VerdictStatus, string> = {
  recommended: 'Recommended',
  review: 'Review first',
  master: 'Vector master',
  no_upgrade: 'No verified upgrade',
  not_audited: 'Added since audit',
}

const filterLabels: Record<string, string> = {
  latest: 'Newly audited',
  candidates: 'With suggestions',
  recommended: 'Recommended',
  review: 'Review first',
  master: 'Vector master',
  all: 'Entire corpus',
  no_upgrade: 'No verified upgrade',
  not_audited: 'Added since audit',
  undecided: 'Still to decide',
  decided: 'Decided',
}

let store = new ReviewStore()
const preferredCandidates = new Map<string, string>()
let catalog: Catalog
let entries: Array<ComparisonEntry> = []
let visible: Array<ComparisonEntry> = []
let selected: ComparisonEntry | undefined
let candidate: Candidate | undefined
let mode: 'side' | 'wipe' | 'toggle' = 'side'
let view: 'original' | 'crop' = 'original'
let zoom = 1
let imageError = false
let ready = false
let peek = false
let announcementTimer: ReturnType<typeof setTimeout> | undefined

const stage = new ComparisonStage(get('stage'), state => {
  zoom = state.zoom
  el.zoomValue.textContent = state.loading ? 'Loading…' : state.fit ? 'Fit' : Math.round(state.zoom * 100) + '%'
  el.zoomValue.title = 'Displayed scale of the suggested image, or the current image when no suggestion exists.'
  if (state.error) {
    imageError = true
    announce(state.error, true)
  } else if (imageError) {
    imageError = false
    el.message.textContent = ''
    el.message.dataset.error = 'false'
  }
})

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (className) node.className = className
  return node
}

function announce(message: string, error = false) {
  clearTimeout(announcementTimer)
  el.message.textContent = message
  el.message.dataset.error = String(error)
  if (!error) announcementTimer = setTimeout(() => {el.message.textContent = ''}, 6000)
}

function bytes(value: number) {
  if (value >= 1_000_000) return (value / 1_000_000).toFixed(1) + ' mb'
  if (value >= 1000) return Math.round(value / 1000) + ' kb'
  return value + ' b'
}

function dimensions(asset: {width: number, height: number}) {
  return asset.width + ' × ' + asset.height
}

function isDecided(entry: ComparisonEntry) {
  const choice = store.get(entry.id)?.choice
  return choice === 'keep' || choice === 'candidate'
}

function matchesFilter(entry: ComparisonEntry, filter = el.filter.value) {
  switch (filter) {
    case 'latest': return catalog.focusIds?.includes(entry.id) ?? true
    case 'all': return true
    case 'candidates': return entry.candidates.length > 0
    case 'undecided': return entry.candidates.length > 0 && !isDecided(entry)
    case 'decided': return isDecided(entry)
    default: return entry.status === filter
  }
}

function updateCounts() {
  const decided = entries.filter(isDecided).length
  const revisit = entries.filter(entry => store.get(entry.id)?.choice === 'revisit').length
  const withCandidates = entries.filter(entry => entry.candidates.length > 0).length
  el.inventory.textContent = entries.length + ' images · ' + withCandidates + ' with suggestions'
  el.progress.textContent = decided + ' decided' + (revisit ? ' · ' + revisit + ' to revisit' : '')
  el.export.disabled = store.reviews.size === 0
  for (const option of el.filter.options) {
    option.textContent = (filterLabels[option.value] ?? option.value) + ' · ' + entries.filter(entry => matchesFilter(entry, option.value)).length
  }
}

function renderList() {
  const query = el.search.value.trim().toLocaleLowerCase()
  visible = entries.filter(entry => matchesFilter(entry) && (entry.title + ' ' + entry.id).toLocaleLowerCase().includes(query))
  const fragment = document.createDocumentFragment()
  for (const entry of visible) {
    const review = store.get(entry.id)
    const button = element('button', undefined, 'entry-card')
    button.type = 'button'
    button.dataset.id = entry.id
    button.dataset.status = entry.status
    button.dataset.selected = String(entry.id === selected?.id)
    button.setAttribute('aria-current', entry.id === selected?.id ? 'true' : 'false')
    const thumb = element('img', undefined, 'entry-thumb')
    thumb.src = entry.current.thumbnail
    thumb.alt = ''
    thumb.loading = 'lazy'
    thumb.width = 64
    thumb.height = 64
    const copy = element('span', undefined, 'entry-text')
    copy.append(element('span', entry.title, 'entry-title'))
    const decisionLabel = review?.choice === 'keep' ? 'Keep current' : review?.choice === 'candidate' ? 'Use candidate' : review?.choice === 'revisit' ? 'Revisit' : ''
    const label = decisionLabel || statusLabels[entry.status]
    copy.append(element('span', label, 'entry-subline'))
    const dot = element('span', decisionLabel ? review?.choice === 'revisit' ? '↺' : '✓' : entry.candidates.length ? String(entry.candidates.length) : '·', 'entry-dot')
    dot.setAttribute('aria-hidden', 'true')
    button.append(thumb, copy, dot)
    button.addEventListener('click', () => {
      selectEntry(entry, undefined, true)
      get('stage').querySelector<HTMLElement>('.pc-side:not([hidden]) [data-viewport="current"], .pc-overlay:not([hidden])')?.focus({preventScroll: true})
    })
    fragment.append(button)
  }
  if (!visible.length) {
    const empty = element('div', undefined, 'list-empty')
    empty.append(element('strong', 'No matching images'), element('p', 'Try another name or filter.'))
    fragment.append(empty)
  }
  el.list.replaceChildren(fragment)
  el.listCount.textContent = visible.length + (visible.length === 1 ? ' image' : ' images')
  updateCounts()
  updateNavigation()
}

function updateNavigation() {
  const index = visible.findIndex(entry => entry.id === selected?.id)
  el.position.textContent = index >= 0 ? (index + 1) + ' / ' + visible.length : '—'
  el.previous.disabled = visible.length < 2
  el.next.disabled = visible.length < 2
}

function applyFilter() {
  renderList()
  if (visible.length && !visible.some(entry => entry.id === selected?.id)) selectEntry(visible[0])
  else if (!visible.length) {
    // Keep the open comparison available while the user refines an empty search.
    el.position.textContent = 'No matches'
  }
}

function safeExternal(url: string | undefined) {
  if (!url) return
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href
  } catch {}
}

function link(label: string, href: string, external = true) {
  const anchor = element('a', label)
  anchor.href = href
  if (external) {
    anchor.target = '_blank'
    anchor.rel = 'noopener noreferrer'
  }
  return anchor
}

function renderMeta(root: HTMLElement, label: string, asset: ImageAsset | undefined, extra?: string) {
  root.replaceChildren()
  root.append(element('span', label, 'meta-eyebrow'))
  if (!asset) {
    root.append(element('strong', 'No suggested replacement'))
    root.append(element('p', 'The research notes explain what was checked.'))
    return
  }
  root.append(element('strong', dimensions(asset)))
  const details = [asset.format.toUpperCase(), bytes(asset.bytes)]
  if (extra) details.push(extra)
  root.append(element('span', details.join(' · '), 'meta-detail'))
  const links = element('div', undefined, 'meta-links')
  const download = link(root === el.currentMeta ? 'Download original' : 'Download', asset.downloadUrl, false)
  download.download = ''
  links.append(download)
  const source = safeExternal(asset.sourceUrl)
  if (source) links.append(link('Source ↗', source))
  root.append(links)
}

function activeCurrent() {
  if (!selected) return
  const original = selected.current
  if (view === 'crop' && original.crop) return {...original, ...original.crop, label: 'Current crop'}
  return {...original, label: 'Current'}
}

function renderComparison() {
  if (!selected) return
  stage.peekCurrent(false)
  peek = false
  const current = activeCurrent()!
  const usingCrop = view === 'crop' && Boolean(selected.current.crop)
  el.original.setAttribute('aria-pressed', String(!usingCrop))
  el.crop.setAttribute('aria-pressed', String(usingCrop))
  el.crop.disabled = !selected.current.crop
  el.crop.title = selected.current.crop ? 'Compare the generation crop with the suggested full image.' : 'This entry has no explicit crop.'
  renderMeta(el.currentMeta, usingCrop ? 'Current · generation crop' : 'Current · full image', selected.current, selected.current.crop ? 'Crop ' + dimensions(selected.current.crop) : undefined)
  if (usingCrop) {
    const heading = el.currentMeta.querySelector('strong')
    if (heading) heading.textContent = dimensions(current)
    const details = el.currentMeta.querySelector('.meta-detail')
    if (details) details.textContent = 'Crop from ' + dimensions(selected.current) + ' original'
  }
  renderMeta(el.candidateMeta, candidate?.isVector ? 'Suggested · vector master' : 'Suggested · full image', candidate, candidate?.isVector ? 'Scalable SVG' : undefined)
  el.match.textContent = candidate?.match || (candidate ? 'Compare the framing and fine details before choosing.' : '')
  if (usingCrop && candidate) el.match.textContent += ' The current side shows your generation crop; the suggested side remains the full source.'
  el.match.hidden = !el.match.textContent
  el.provenance.textContent = [candidate?.provenance, candidate?.notes].filter(Boolean).join(' ')
  el.provenance.hidden = !el.provenance.textContent
  const hasCandidate = Boolean(candidate)
  el.wipe.disabled = !hasCandidate
  el.toggle.disabled = !hasCandidate
  el.candidate.disabled = !hasCandidate
  const displayMode = hasCandidate ? mode : 'side'
  updateStageHint(displayMode)
  stage.setMode(displayMode)
  for (const [button, value] of [[el.side, 'side'], [el.wipe, 'wipe'], [el.toggle, 'toggle']] as const) {
    button.setAttribute('aria-pressed', String(value === displayMode))
  }
  void stage.setImages(current, candidate ? {...candidate, label: 'Suggested'} : undefined).catch(error => announce('Could not display this comparison: ' + String(error), true))
}

function updateStageHint(displayMode: 'side' | 'wipe' | 'toggle') {
  const hint = document.querySelector<HTMLElement>('.keyboard-hint')
  if (hint) hint.textContent = displayMode === 'toggle' ? 'Hold Space for current · release for suggested' : 'Scroll to zoom · drag to pan'
}

function renderReview() {
  if (!selected) return
  const review = store.get(selected.id)
  el.keep.setAttribute('aria-pressed', String(review?.choice === 'keep'))
  el.candidate.setAttribute('aria-pressed', String(review?.choice === 'candidate' && review.candidateId === candidate?.id))
  el.revisit.setAttribute('aria-pressed', String(review?.choice === 'revisit'))
  el.clear.disabled = !review
  el.note.value = review?.note ?? ''
  el.note.disabled = false
  el.saveState.textContent = store.persistent ? 'Saved in this browser. Export to keep a copy.' : 'Browser storage is unavailable. Export to keep your choices.'
  el.saveState.dataset.warning = String(!store.persistent)
  if (review?.choice === 'candidate' && review.candidateId !== candidate?.id) {
    const chosen = selected.candidates.find(item => item.id === review.candidateId)
    if (chosen) el.saveState.textContent = 'Chosen: ' + chosen.label + '. Viewing another candidate.'
  }
}

function renderSources() {
  if (!selected) return
  const urls = new Set<string>()
  const fragment = document.createDocumentFragment()
  const sources = [...selected.sources]
  if (candidate?.pageUrl) sources.unshift({url: candidate.pageUrl, label: 'Candidate source page'})
  for (const source of sources) {
    const url = safeExternal(source.url)
    if (!url || urls.has(url)) continue
    urls.add(url)
    fragment.append(link(source.label || new URL(url).hostname, url))
  }
  el.sources.replaceChildren(fragment)
}

function updateHash() {
  if (!selected) return
  const hash = '#' + encodeURIComponent(selected.id) + (candidate && selected.candidates.length > 1 ? '/' + encodeURIComponent(candidate.id) : '')
  if (location.hash !== hash) history.replaceState(null, '', hash)
}

function selectEntry(entry: ComparisonEntry, candidateId?: string, closeBrowse = false) {
  clearTimeout(announcementTimer)
  el.message.textContent = ''
  el.message.dataset.error = 'false'
  imageError = false
  selected = entry
  const chosenId = candidateId ?? preferredCandidates.get(entry.id) ?? store.get(entry.id)?.candidateId
  candidate = entry.candidates.find(item => item.id === chosenId) ?? entry.candidates[0]
  el.subject.textContent = entry.title
  el.entryId.textContent = entry.id
  el.verdict.textContent = statusLabels[entry.status]
  el.verdict.dataset.status = entry.status
  el.summary.textContent = entry.summary
  el.candidateSelect.replaceChildren()
  if (entry.candidates.length) {
    for (const item of entry.candidates) {
      const option = element('option', item.label + ' · ' + dimensions(item))
      option.value = item.id
      el.candidateSelect.append(option)
    }
    el.candidateSelect.value = candidate!.id
  } else {
    const option = element('option', 'No suggested replacement')
    option.value = ''
    el.candidateSelect.append(option)
  }
  el.candidateSelect.disabled = entry.candidates.length < 2
  el.candidateSelectLabel.hidden = entry.candidates.length === 0
  document.title = entry.title + ' · Paintify source review'
  renderComparison()
  renderSources()
  renderReview()
  renderList()
  updateHash()
  if (closeBrowse) {
    document.body.dataset.browse = 'false'
    el.browse.setAttribute('aria-expanded', 'false')
  }
}

function step(direction: number) {
  if (!visible.length) return
  const index = visible.findIndex(entry => entry.id === selected?.id)
  const next = index < 0 ? direction < 0 ? visible.length - 1 : 0 : (index + direction + visible.length) % visible.length
  selectEntry(visible[next])
}

function choose(choice: ReviewChoice) {
  if (!selected || (choice === 'candidate' && !candidate)) return
  const title = selected.title
  store.set(selected.id, {choice, ...(choice === 'candidate' ? {candidateId: candidate!.id} : {})})
  renderReview()
  applyFilter()
  announce(choice === 'keep' ? 'Marked “' + title + '” to keep its current image.' : choice === 'candidate' ? 'Marked “' + title + '” to use this candidate.' : 'Marked “' + title + '” to revisit.')
}

el.search.addEventListener('input', applyFilter)
el.filter.addEventListener('change', applyFilter)
el.previous.addEventListener('click', () => step(-1))
el.next.addEventListener('click', () => step(1))
el.candidateSelect.addEventListener('change', () => {
  if (!selected) return
  candidate = selected.candidates.find(item => item.id === el.candidateSelect.value)
  if (candidate) preferredCandidates.set(selected.id, candidate.id)
  renderComparison()
  renderSources()
  renderReview()
  updateHash()
})
for (const [button, value] of [[el.side, 'side'], [el.wipe, 'wipe'], [el.toggle, 'toggle']] as const) {
  button.addEventListener('click', () => {
    mode = value
    stage.setMode(mode)
    updateStageHint(mode)
    for (const [other, otherMode] of [[el.side, 'side'], [el.wipe, 'wipe'], [el.toggle, 'toggle']] as const) other.setAttribute('aria-pressed', String(otherMode === mode))
  })
}
el.original.addEventListener('click', () => {view = 'original'; renderComparison()})
el.crop.addEventListener('click', () => {view = 'crop'; renderComparison()})
el.fit.addEventListener('click', () => stage.setZoom('fit'))
el.actual.addEventListener('click', () => stage.setZoom('actual'))
el.zoomOut.addEventListener('click', () => stage.setZoom(Math.max(0.01, zoom / 1.4)))
el.zoomIn.addEventListener('click', () => stage.setZoom(Math.min(32, zoom * 1.4)))
el.background.addEventListener('change', () => stage.setBackground(el.background.value as 'checker' | 'dark' | 'light'))
el.pixelated.addEventListener('change', () => stage.setPixelated(el.pixelated.checked))
el.keep.addEventListener('click', () => choose('keep'))
el.candidate.addEventListener('click', () => choose('candidate'))
el.revisit.addEventListener('click', () => choose('revisit'))
el.clear.addEventListener('click', () => {
  if (!selected) return
  store.clear(selected.id)
  renderReview()
  applyFilter()
  announce('Cleared this image’s choice and note.')
})
el.note.addEventListener('input', () => {
  if (!selected) return
  store.set(selected.id, {note: el.note.value})
  el.clear.disabled = false
  el.saveState.textContent = store.persistent ? 'Saved in this browser. Export to keep a copy.' : 'Browser storage is unavailable. Export to keep your choices.'
  updateCounts()
})
el.browse.addEventListener('click', () => {
  const open = document.body.dataset.browse !== 'true'
  document.body.dataset.browse = String(open)
  el.browse.setAttribute('aria-expanded', String(open))
  if (open) el.search.focus()
})
el.export.addEventListener('click', () => {
  const snapshot = store.snapshot()
  const result = {
    ...snapshot,
    app: 'paintify-source-review',
    auditDate: catalog.auditDate,
    exportedAt: new Date().toISOString(),
    context: Object.fromEntries(entries.filter(entry => store.get(entry.id)).map(entry => [entry.id, {
      title: entry.title,
      current: {width: entry.current.width, height: entry.current.height, source: entry.current.sourceUrl},
      candidates: entry.candidates.map(item => ({id: item.id, label: item.label, source: item.sourceUrl, page: item.pageUrl, width: item.width, height: item.height})),
    }])),
  }
  const blob = new Blob([JSON.stringify(result, null, 2) + '\n'], {type: 'application/json'})
  const url = URL.createObjectURL(blob)
  const anchor = link('', url, false)
  anchor.download = 'paintify-source-review-' + new Date().toLocaleDateString('sv-SE', {timeZone: 'Europe/Berlin'}) + '.json'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  announce('Exported review choices and source references.')
})
el.import.addEventListener('click', () => {if (ready) el.importFile.click()})
el.importFile.addEventListener('change', async () => {
  const file = el.importFile.files?.[0]
  if (!file || !ready) return
  try {
    if (file.size > 5_000_000) throw new Error('The review file is too large.')
    const result = store.import(await file.text(), entries, catalog.focusIds ? catalog.auditDate : undefined)
    applyFilter()
    renderReview()
    announce('Imported ' + result.imported + ' reviews.' + (result.skipped ? ' Skipped ' + result.skipped + ' entries outside this catalog.' : ''))
  } catch (error) {
    announce(error instanceof Error ? error.message : String(error), true)
  } finally {
    el.importFile.value = ''
  }
})

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (Boolean(target.closest('input, textarea, select, [contenteditable="true"]')) || target.isContentEditable)
}

window.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    if (document.body.dataset.browse === 'true') {
      event.preventDefault()
      document.body.dataset.browse = 'false'
      el.browse.setAttribute('aria-expanded', 'false')
      el.browse.focus()
    }
    stage.peekCurrent(false)
    peek = false
    return
  }
  if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return
  if (event.code === 'Space' && candidate && mode === 'toggle') {
    // Native buttons keep their Space activation; the unfocused stage supports the hold shortcut.
    if (event.target instanceof HTMLElement && event.target.closest('button, a, summary')) return
    event.preventDefault()
    if (!peek) {
      stage.peekCurrent(true)
      peek = true
    }
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault()
    step(-1)
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    step(1)
  } else if (event.key === '0') stage.setZoom('fit')
  else if (event.key === '1') stage.setZoom('actual')

})
window.addEventListener('keyup', event => {
  if (event.code === 'Space' && peek) {
    stage.peekCurrent(false)
    peek = false
  }
})
window.addEventListener('blur', () => {stage.peekCurrent(false); peek = false})

function entryFromHash() {
  try {
    const [id, candidateId] = location.hash.slice(1).split('/').map(decodeURIComponent)
    const entry = entries.find(item => item.id === id)
    return entry ? {entry, candidateId} : undefined
  } catch {}
}

window.addEventListener('hashchange', () => {
  const requested = entryFromHash()
  if (requested) {
    if (!matchesFilter(requested.entry)) el.filter.value = 'all'
    el.search.value = ''
    selectEntry(requested.entry, requested.candidateId)
  }
})

async function start() {
  el.export.disabled = true
  el.import.disabled = true
  el.previous.disabled = true
  el.next.disabled = true
  el.note.disabled = true
  const response = await fetch('./catalog.json')
  if (!response.ok) throw new Error('Could not load the comparison catalog (HTTP ' + response.status + ').')
  catalog = await response.json() as Catalog
  if (catalog.version !== 1 || !Array.isArray(catalog.entries)) throw new Error('This catalog version is not supported.')
  const rank: Record<VerdictStatus, number> = {recommended: 0, review: 1, master: 2, no_upgrade: 3, not_audited: 4}
  entries = [...catalog.entries].sort((a, b) => rank[a.status] - rank[b.status] || a.title.localeCompare(b.title))
  if (!entries.length) throw new Error('The comparison catalog is empty.')
  if (catalog.focusIds) {
    // Preserve earlier choices in their original store; new candidates start undecided.
    store = new ReviewStore(undefined, 'paintify-source-review:' + catalog.auditDate + ':v1')
  } else {
    el.filter.value = 'candidates'
  }
  el.inventory.title = 'Audit updated ' + catalog.auditDate
  const requested = entryFromHash()
  if (requested && !matchesFilter(requested.entry)) el.filter.value = 'all'
  renderList()
  selectEntry(requested?.entry ?? visible[0] ?? entries[0], requested?.candidateId)
  ready = true
  el.import.disabled = false
  document.body.dataset.ready = 'true'
}

void start().catch(error => {
  el.inventory.textContent = 'Catalog unavailable'
  el.progress.textContent = 'Unable to load collection'
  el.verdict.textContent = 'Unavailable'
  el.subject.textContent = 'Could not load the collection'
  el.summary.textContent = 'Reload the page to try again.'
  el.list.replaceChildren(element('p', 'The catalog could not be loaded.', 'list-empty'))
  stage.destroy()
  get('stage').replaceChildren(element('p', 'The comparison is unavailable until the catalog loads.', 'stage-empty'))
  announce(error instanceof Error ? error.message : String(error), true)
})
