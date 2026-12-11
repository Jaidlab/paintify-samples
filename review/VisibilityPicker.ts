import {VisibilitySelection, type VisibilityLists} from '../src/lib/review/visibility.ts'
import {button, element, input} from '../crop/dom.ts'
import {itemPreview} from './itemPreview.ts'

type Kind = keyof VisibilityLists
const kinds = ['items', 'styles', 'models'] as const
const titles = {items: 'Items', styles: 'Styles', models: 'Models'}
const storageKey = 'paintify.review.filters.v1'

export class VisibilityPicker {
  private readonly selections: Record<Kind, VisibilitySelection>
  private readonly dialog = element<HTMLDialogElement>('visibility')
  private readonly search = input('list-search')
  private readonly choices = element('choices')
  private kind: Kind = 'items'
  private changed = false
  private readonly populated: Partial<Record<Kind, ReadonlySet<string>>> = {}

  constructor(private readonly lists: VisibilityLists, refresh: () => void, legacyDefaultModel?: string) {
    let saved: Partial<Record<Kind, unknown>> | null = null
    try {
      // Seed the shared filters from the old active model’s explicit item/style choices, never its single-model selection.
      const preferred = localStorage.getItem('paintify.review.model')
      const model = lists.models.some(choice => choice.id === preferred) ? preferred : legacyDefaultModel
      const legacy = model === 'muse' ? ['paintify.muse-review.visibility.v2', 'paintify.muse-review.visibility.v1'] : model ? ['paintify.review.visibility.' + model] : []
      for (const key of [storageKey, ...legacy]) {
        const value = localStorage.getItem(key)
        if (value) { saved = JSON.parse(value); break }
      }
    } catch { /* Use catalog defaults when storage is unavailable. */ }
    this.selections = {items: new VisibilitySelection(lists.items, saved?.items), styles: new VisibilitySelection(lists.styles, saved?.styles), models: new VisibilitySelection(lists.models, saved?.models)}
    for (const kind of kinds) {
      const trigger = button(kind + '-list')
      trigger.disabled = false
      trigger.onclick = () => this.openList(kind)
      this.updateCount(kind)
    }
    this.search.oninput = () => this.renderList()
    this.choices.onchange = event => {
      const box = event.target
      if (box instanceof HTMLInputElement) this.setVisible([box], box.checked)
    }
    button('list-show').onclick = () => this.setVisible(this.choices.querySelectorAll('input'), true)
    button('list-hide').onclick = () => this.setVisible(this.choices.querySelectorAll('input'), false)
    button('visibility-done').onclick = () => this.dialog.close()
    this.dialog.onclose = () => {
      // Rebuild the thumbnail matrix once, not on every checkbox click.
      if (this.changed) refresh()
      this.changed = false
    }
  }

  get open() { return this.dialog.open }

  setDefaults(kind: 'items' | 'styles', populated: ReadonlySet<string>) {
    this.populated[kind] = populated
    this.updateCount(kind)
  }

  isVisible(kind: Kind, id: string) { return this.selections[kind].isVisible(id, this.populated[kind]) }

  private updateCount(kind: Kind) {
    const total = this.lists[kind].length
    const count = this.lists[kind].filter(({id}) => this.isVisible(kind, id)).length
    const title = titles[kind]
    button(kind + '-list').textContent = count === total ? title : `${title} (${count}/${total})`
    if (kind === this.kind) element('list-count').textContent = `${count}/${total} visible`
  }

  private setVisible(boxes: Iterable<HTMLInputElement>, visible: boolean) {
    for (const box of boxes) {
      this.selections[this.kind].setVisible(box.value, visible)
      box.checked = visible
    }
    this.changed = true
    this.updateCount(this.kind)
    try {
      localStorage.setItem(storageKey, JSON.stringify(this.selections))
    } catch { /* Keep the selection for this tab. */ }
  }

  private openList(kind: Kind) {
    this.kind = kind
    element('visibility-title').textContent = titles[kind]
    this.search.value = ''
    this.search.placeholder = `Find ${kind}…`
    this.updateCount(kind)
    this.renderList()
    this.dialog.showModal()
  }

  private renderList() {
    const query = this.search.value.trim().toLowerCase()
    const fragment = document.createDocumentFragment()
    for (const {id, label, thumbnail} of this.lists[this.kind]) {
      if (!`${label} ${id}`.toLowerCase().includes(query)) continue
      const row = document.createElement('label')
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.checked = this.isVisible(this.kind, id)
      box.value = id
      row.append(box)
      if (this.kind === 'items') row.append(itemPreview(thumbnail))
      row.append(label)
      fragment.append(row)
    }
    const empty = !fragment.childElementCount
    const scope = query ? 'matches' : 'all'
    button('list-show').textContent = `Show ${scope}`
    button('list-hide').textContent = `Hide ${scope}`
    button('list-show').disabled = button('list-hide').disabled = empty
    if (empty) fragment.append('No matches.')
    this.choices.replaceChildren(fragment)
    this.choices.scrollTop = 0
  }
}
