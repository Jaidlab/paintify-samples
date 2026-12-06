import type {Sample} from '../src/lib/crop/entries.ts'
import type {CropPreset} from '../src/lib/crop/geometry.ts'
import type {RatioUnits} from '../src/lib/crop/presets.ts'

import {aspectRatios, reverseRatio} from '../src/lib/crop/aspects.ts'
import {entryForFile, sampleLabel, sampleOptionLabel, supportedFilename} from '../src/lib/crop/entries.ts'
import {defaultPreset, snapPreset} from '../src/lib/crop/geometry.ts'
import {formatLibrary, formatPreset, omitSourceRatio} from '../src/lib/crop/presetCode.ts'
import {readLibrary} from '../src/lib/crop/readLibrary.ts'
import {CropStage} from './CropStage.ts'
import {LocalPresets} from './LocalPresets.ts'
import {decodeImage} from './decode.ts'
import {button, element, input, select} from './dom.ts'

function status(message: string, error = false) {
  element('status').textContent = message
  element('status').classList.toggle('error', error)
}
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error)

const book = new LocalPresets(ok => {
  const note = element('storage-note')
  note.textContent = ok ? 'Saved in this browser. Export your library to keep a copy.' : 'Browser storage is unavailable. Export your library before leaving.'
  note.classList.toggle('error', !ok)
})

const samples: Array<Sample> = await fetch('./entries.json').then(response => {
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }
  return response.json()
}).catch(error => {
  status(`The sample catalog could not be loaded. You can still open files: ${messageOf(error)}`, true)
  return []
})
const byKey = new Map(samples.map(sample => [sample.key, sample]))
const files = new Map<string, File>
const fileEntries = new Map<string, string>
const lastNames = new Map<string, string>
const references = select('reference')
const entries = select('entry')
const presets = select('preset')
const snap = input('snap-integers')
const snapPreference = 'paintify-crop/snap-integers'
const onGrid = (value: CropPreset) => snap.checked ? snapPreset(value) : value
// An empty preset name identifies the read-only, repository-defined crop. Saved names are never empty.
const corpusPreset = ''
let reference = ''
let entry = ''
let name = 'default'
let preset = defaultPreset()
let load: AbortController | undefined
const stage = new CropStage(edit)
const currentOptions = () => omitSourceRatio(preset, stage.dimensions)
function groupOption(target: HTMLSelectElement, group: string, option: HTMLOptionElement) {
  let parent = [...target.querySelectorAll('optgroup')].find(item => item.label === group)
  if (!parent) {
    parent = document.createElement('optgroup')
    parent.label = group
    target.append(parent)
  }
  parent.append(option)
}
for (const sample of samples) {
  groupOption(references, sample.key.split('/')[0], new Option(sampleOptionLabel(sample), sample.key))
}
function updateEntryList() {
  entries.replaceChildren(new Option('Choose an entry…', ''))
  for (const sample of samples) {
    groupOption(entries, 'corpus', new Option(sampleOptionLabel(sample), sample.key))
  }
  entries.value = entry
}
function updateNames() {
  const names = book.names(entry)
  if (name !== corpusPreset && !names.includes(name)) {
    names.unshift(name)
  }
  const options = names.map(value => new Option(value, value))
  if (byKey.get(entry)?.crop) options.unshift(new Option('Corpus crop (meta.ts)', corpusPreset))
  presets.replaceChildren(...options)
  presets.value = name
  presets.disabled = !entry
  button('save-as').disabled = !entry
  button('remove').disabled = !book.get(entry, name)
  button('export').disabled = !book.keys().length
}
function chooseEntry(key: string, requested = lastNames.get(key)) {
  if (!byKey.has(key)) key = ''
  entry = key
  entries.value = key
  const corpusCrop = byKey.get(key)?.crop
  const fallback = corpusCrop ? corpusPreset : book.get(key, 'default') ? 'default' : book.names(key).toSorted()[0] ?? 'default'
  name = requested !== undefined && (requested === corpusPreset ? corpusCrop : book.get(key, requested)) ? requested : fallback
  lastNames.set(key, name)
  // The repository crop is displayed exactly; browser drafts remain independently editable.
  preset = name === corpusPreset && corpusCrop ? {...corpusCrop} : onGrid(book.get(key, name) ?? defaultPreset())
  element<HTMLFieldSetElement>('controls').disabled = !key
  element('surface').inert = !key
  button('copy').disabled = !key
  updateNames()
  render()
}
function edit(next: CropPreset, typing?: HTMLInputElement) {
  if (!entry) {
    return
  }
  preset = onGrid(next)
  if (name === corpusPreset) {
    // Editing the repository crop creates a new local draft without overwriting it or older drafts.
    name = 'draft'
    for (let index = 2; book.get(entry, name); index++) name = 'draft ' + index
    lastNames.set(entry, name)
  }
  const firstEdit = !book.get(entry, name)
  book.set(entry, name, preset)
  if (firstEdit) {
    updateNames()
  }
  render(typing)
}
const aspect = select('aspect')
const ratio = input('ratio')
for (const option of aspectRatios) {
  aspect.add(new Option(option.label, String(option.ratio)), aspect.options.length - 1)
}
function setRatio(value: number | undefined, typing?: HTMLInputElement) {
  const {ratio: _ratio, ...rest} = preset
  edit(value === undefined ? rest : {...rest, ratio: value}, typing)
}
const shortcuts = [...element('aspect-shortcuts').querySelectorAll<HTMLButtonElement>('button[value]')].map(control => {
  const value = aspectRatios.find(option => option.label === control.value)?.ratio
  control.addEventListener('click', () => setRatio(value))
  return {control, value}
})
const reverse = button('reverse-aspect')
reverse.addEventListener('click', () => {
  const inverse = reverseRatio(preset.ratio, stage.dimensions)
  // A square is unchanged; in particular don’t freeze a square Source preset at 1:1.
  if (inverse !== undefined && inverse !== 1) setRatio(inverse)
})
aspect.addEventListener('change', () => {
  if (aspect.value === 'custom') {
    ratio.focus()
    ratio.select()
    return
  }
  setRatio(aspect.value ? Number(aspect.value) : undefined)
})
ratio.addEventListener('input', () => {
  if (!ratio.value && !ratio.validity.badInput) {
    setRatio(undefined, ratio)
  } else if (Number.isFinite(ratio.valueAsNumber) && ratio.valueAsNumber > 0) {
    setRatio(ratio.valueAsNumber, ratio)
  }
})
ratio.addEventListener('blur', () => render())
const axisKeys = ['size', 'x', 'y'] as const
const axes = axisKeys.map(key => {
  const label = {
    size: 'Size',
    x: 'Horizontal',
    y: 'Vertical',
  }[key]
  const row = document.createElement('div')
  row.className = 'axis'
  // All identifiers and labels here are constants, not filenames or user input.
  row.innerHTML = `<label for="${key}">${label} %</label><input type="range" aria-label="${label} percentage" min="0" max="100" step="0.1"><input type="number" id="${key}" min="0" max="100" step="any">`
  element('axes').append(row)
  const [range, number] = row.querySelectorAll('input')
  range.addEventListener('input', () => edit({
    ...preset,
    [key]: range.valueAsNumber,
  }))
  number.addEventListener('input', () => {
    const value = number.valueAsNumber
    // A pasted fraction is a valid edit even when the native step is 1: snap it instead of discarding it.
    if (Number.isFinite(value) && (snap.checked || (value >= 0 && value <= 100))) {
      edit({
        ...preset,
        [key]: value,
      }, number)
    }
  })
  number.addEventListener('blur', () => render())
  return {
    key,
    range,
    number,
  }
})
function updateSnapControls() {
  for (const {range, number} of axes) {
    range.step = snap.checked ? '1' : '0.1'
    number.step = snap.checked ? '1' : 'any'
  }
  element('nudge-unit').textContent = snap.checked ? 'percentage point' : 'pixel'
}
snap.addEventListener('change', () => {
  updateSnapControls()
  const next = onGrid(preset)
  if (name === corpusPreset) render()
  else if (next !== preset) edit(next)
  else chooseEntry(entry, name)
  try {
    localStorage.setItem(snapPreference, String(snap.checked))
  } catch {
    status('The snapping preference applies to this tab only because browser storage is unavailable.')
  }
})
function render(typing?: HTMLInputElement) {
  const box = stage.draw(preset, snap.checked)
  const ratioValue = preset.ratio?.toString() ?? ''
  aspect.value = [...aspect.options].some(option => option.value === ratioValue) ? ratioValue : 'custom'
  for (const {control, value} of shortcuts) {
    control.setAttribute('aria-pressed', String(value === preset.ratio))
  }
  reverse.disabled = reverseRatio(preset.ratio, stage.dimensions) === undefined
  if (typing !== ratio) {
    ratio.value = ratioValue
  }
  for (const {key, range, number} of axes) {
    const locked = box && (key === 'x' && box.width === stage.dimensions!.width || key === 'y' && box.height === stage.dimensions!.height)
    for (const field of [range, number]) {
      field.disabled = Boolean(locked)
      field.title = locked ? 'The crop fills this axis.' : ''
    }
    range.value = String(preset[key])
    if (typing !== number || (snap.checked && number.valueAsNumber !== preset[key])) {
      number.value = String(preset[key])
    }
  }
  element('options').textContent = entry ? formatPreset(currentOptions()) : '–'
}
async function fetchSample(sample: Sample, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(sample.url, {signal})
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }
  return response.blob()
}
async function openReference(id: string, readyMessage = '') {
  load?.abort()
  const controller = new AbortController
  load = controller
  const {signal} = controller
  const sample = byKey.get(id)
  const file = files.get(id)
  if (!file && !sample) {
    references.value = reference
    return
  }
  const filename = file?.name ?? sampleLabel(sample!)
  references.value = id
  status(`Opening ${filename}…`)
  let bitmap: ImageBitmap | undefined
  try {
    const blob = file ?? await fetchSample(sample!, signal)
    bitmap = await decodeImage(blob, signal)
    signal.throwIfAborted()
    stage.show(bitmap, filename)
    reference = id
    const key = sample?.key ?? fileEntries.get(id) ?? entryForFile(filename, samples, entry)
    if (file) {
      fileEntries.set(id, key)
    }
    updateEntryList()
    chooseEntry(key, sample?.crop ? corpusPreset : undefined)
    status(key ? readyMessage : 'Choose a corpus entry for this reference before editing.')
  } catch (error) {
    if (!signal.aborted) {
      references.value = reference
      status(`Could not open ${filename}: ${messageOf(error)}`, true)
    }
  } finally {
    bitmap?.close()
  }
}
references.addEventListener('change', () => void openReference(references.value))
entries.addEventListener('change', () => {
  const key = entries.value
  if (!key) {
    entries.value = entry
    return
  }
  // Browsing catalog entries opens their originals. A dropped reference stays put so it can be assigned.
  if (!files.has(reference) && byKey.has(key)) {
    void openReference(key)
    return
  }
  if (files.has(reference)) {
    fileEntries.set(reference, key)
  }
  chooseEntry(key)
  status('')
})
presets.addEventListener('change', () => chooseEntry(entry, presets.value))
function openFiles(list: FileList) {
  const accepted = [...list].filter(file => supportedFilename.test(file.name) || /^image\/(?:jpeg|jxl|png|webp)$/.test(file.type))
  if (!accepted.length) {
    status('Choose a PNG, WebP, JPEG XL or JPEG image.', true)
    return
  }
  let first = ''
  for (const file of accepted) {
    const id = `file:${files.size + 1}`
    first ||= id
    files.set(id, file)
    groupOption(references, 'Opened files', new Option(file.name, id))
  }
  const messages: string[] = []
  if (accepted.length > 1) messages.push(`Opened ${accepted.length} files. Switch between them under Reference image.`)
  if (accepted.length < list.length) messages.push('Skipped unsupported files.')
  void openReference(first, messages.join(' '))
}
const picker = input('files')
button('browse').addEventListener('click', () => picker.click())
picker.addEventListener('change', () => {
  if (picker.files?.length) openFiles(picker.files)
  picker.value = ''
})
let dragDepth = 0
document.addEventListener('dragenter', event => {
  if (!event.dataTransfer?.types.includes('Files')) {
    return
  }
  event.preventDefault()
  dragDepth++
  document.body.classList.add('dragging')
})
document.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1)
  if (!dragDepth) {
    document.body.classList.remove('dragging')
  }
})
document.addEventListener('dragover', event => {
  if (event.dataTransfer?.types.includes('Files')) {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }
})
document.addEventListener('drop', event => {
  event.preventDefault()
  dragDepth = 0
  document.body.classList.remove('dragging')
  if (event.dataTransfer?.files.length) {
    openFiles(event.dataTransfer.files)
  }
})
const dialog = element<HTMLDialogElement>('name-dialog')
const newName = input('new-name')
button('save-as').addEventListener('click', () => {
  newName.value = book.get(entry, name) ? '' : name
  newName.setCustomValidity('')
  dialog.returnValue = ''
  dialog.showModal()
  newName.select()
})
dialog.querySelector('form')!.addEventListener('submit', event => {
  const value = newName.value.trim()
  newName.setCustomValidity(!value ? 'Enter a preset name.' : (book.get(entry, value) ? 'That preset already exists. Choose another name.' : ''))
  if (!newName.reportValidity()) {
    event.preventDefault()
  }
})
newName.addEventListener('input', () => newName.setCustomValidity(''))
button('cancel-name').addEventListener('click', () => dialog.close('cancel'))
dialog.addEventListener('close', () => {
  if (dialog.returnValue !== 'save') {
    return
  }
  const value = newName.value.trim()
  book.set(entry, value, preset)
  chooseEntry(entry, value)
})
button('remove').addEventListener('click', () => {
  if (!confirm(`Delete “${name}” for ${entry}?`)) {
    return
  }
  book.remove(entry, name)
  chooseEntry(entry)
})
button('reset').addEventListener('click', () => edit(defaultPreset()))
button('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(formatPreset(currentOptions()))
    status(`Copied normal-crop options for ${entry}.`)
  } catch {
    status('Clipboard unavailable. Select and copy the options shown in the inspector.', true)
  }
})
button('export').addEventListener('click', () => {
  const library = book.toJSON()
  // Only the active framing has a known reference here. Leave unrelated stored presets untouched.
  if (book.get(entry, name)) library[entry][name] = currentOptions()
  const url = URL.createObjectURL(new Blob([formatLibrary(library)], {type: 'text/javascript;charset=utf-8'}))
  const link = document.createElement('a')
  link.href = url
  link.download = 'paintify-crops.js'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
})
const libraryFile = input('library-file')
function chooseImportRatioUnits(): Promise<RatioUnits> {
  const dialog = element<HTMLDialogElement>('ratio-units-dialog')
  dialog.returnValue = 'cancel'
  return new Promise((resolve, reject) => {
    dialog.addEventListener('close', () => {
      if (dialog.returnValue === 'aspect' || dialog.returnValue === 'percent') resolve(dialog.returnValue)
      else reject(new DOMException('Import canceled.', 'AbortError'))
    }, {once: true})
    dialog.showModal()
  })
}
button('import').addEventListener('click', () => libraryFile.click())
libraryFile.addEventListener('change', async () => {
  const file = libraryFile.files?.[0]
  libraryFile.value = ''
  if (!file) {
    return
  }
  try {
    const imported = await readLibrary(await file.text(), chooseImportRatioUnits)
    const keys = imported.keys()
    if (!keys.length) {
      throw new Error('The file contains no named presets.')
    }
    const conflicts = keys.some(key => imported.names(key).some(name => book.get(key, name)))
    if (conflicts && !confirm('Replace matching entry/preset names with the imported options? Other presets will be kept.')) {
      return
    }
    book.merge(imported)
    updateEntryList()
    chooseEntry(entry || keys.find(key => byKey.has(key)) || '')
    status(`Imported presets for ${keys.length} ${keys.length === 1 ? 'entry' : 'entries'}.`)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return
    status(`Could not import presets: ${messageOf(error)}`, true)
  }
})

try {
  snap.checked = localStorage.getItem(snapPreference) === 'true'
  book.restore()
} catch (error) {
  status(`Could not read saved presets: ${messageOf(error)}`, true)
}
window.addEventListener('pagehide', () => book.flush())
window.addEventListener('storage', event => {
  try {
    if (event.key && book.receive(event.key, event.newValue)) {
      updateEntryList()
      chooseEntry(entry, name)
    }
  } catch (error) {
    status(`Could not read the changed preset: ${messageOf(error)}`, true)
  }
})
updateSnapControls()
updateEntryList()
chooseEntry('')
