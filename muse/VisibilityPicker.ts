import {VisibilitySelection, type VisibilityLists} from '../src/lib/muse/visibility.ts'
import {button, element, input} from '../crop/dom.ts'

type Kind = keyof VisibilityLists
const storageKey = 'paintify.muse-review.visibility.v2'
const legacyKey = 'paintify.muse-review.visibility.v1'

export class VisibilityPicker {
  private readonly selections: Record<Kind, VisibilitySelection>
  private readonly dialog = element<HTMLDialogElement>('visibility')
  private readonly search = input('list-search')
  private readonly choices = element('choices')
  private kind: Kind = 'items'
  private changed = false

  constructor(private readonly lists: VisibilityLists, refresh: () => void) {
    let saved: Partial<Record<Kind, unknown>> | null = null
    try {
      saved = JSON.parse(localStorage.getItem(storageKey) ?? localStorage.getItem(legacyKey) ?? 'null')
    } catch { /* Use catalog defaults when storage is unavailable. */ }
    this.selections = {items: new VisibilitySelection(lists.items, saved?.items), styles: new VisibilitySelection(lists.styles, saved?.styles)}
    for (const kind of ['items', 'styles'] as const) {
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

  isVisible(kind: Kind, id: string) { return this.selections[kind].isVisible(id) }

  private updateCount(kind: Kind) {
    const total = this.lists[kind].length
    const count = this.lists[kind].filter(({id}) => this.isVisible(kind, id)).length
    const title = kind === 'items' ? 'Items' : 'Styles'
    button(kind + '-list').textContent = count === total ? title : `${title} (${count}/${total})`
    if (kind === this.kind) element('list-count').textContent = `${count} of ${total} ${kind} visible`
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
    element('visibility-title').textContent = kind === 'items' ? 'Visible items' : 'Visible styles'
    element('visibility-hint').textContent = `Uncheck ${kind} to hide their ${kind === 'items' ? 'rows' : 'columns'}.`
    this.search.value = ''
    this.search.placeholder = `Find ${kind}…`
    this.updateCount(kind)
    this.renderList()
    this.dialog.showModal()
  }

  private renderList() {
    const query = this.search.value.trim().toLowerCase()
    const fragment = document.createDocumentFragment()
    for (const {id, label} of this.lists[this.kind]) {
      if (!`${label} ${id}`.toLowerCase().includes(query)) continue
      const row = document.createElement('label')
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.checked = this.isVisible(this.kind, id)
      box.value = id
      row.append(box, label)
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
