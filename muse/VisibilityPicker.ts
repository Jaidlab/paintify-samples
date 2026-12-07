import {button, element, input} from '../crop/dom.ts'

type Lists = Record<'items' | 'styles', {id: string; label: string}[]>
type Kind = keyof Lists
const storageKey = 'paintify.muse-review.visibility.v1'

/** Store exclusions rather than an allowlist, so new corpus items and styles start visible. */
export class VisibilityPicker {
  private readonly hidden = {items: new Set<string>(), styles: new Set<string>()}
  private readonly dialog = element<HTMLDialogElement>('visibility')
  private readonly search = input('list-search')
  private readonly choices = element('choices')
  private kind: Kind = 'items'
  private changed = false

  constructor(private readonly lists: Lists, refresh: () => void) {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
      for (const kind of ['items', 'styles'] as const) {
        if (Array.isArray(saved?.[kind])) {
          for (const {id} of lists[kind]) if (saved[kind].includes(id)) this.hidden[kind].add(id)
        }
      }
    } catch { /* Use the full matrix when storage is unavailable. */ }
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

  isVisible(kind: Kind, id: string) { return !this.hidden[kind].has(id) }

  private updateCount(kind: Kind) {
    const total = this.lists[kind].length
    const count = total - this.hidden[kind].size
    const title = kind === 'items' ? 'Items' : 'Styles'
    button(kind + '-list').textContent = count === total ? title : `${title} (${count}/${total})`
    if (kind === this.kind) element('list-count').textContent = `${count} of ${total} ${kind} visible`
  }

  private setVisible(boxes: Iterable<HTMLInputElement>, visible: boolean) {
    const hidden = this.hidden[this.kind]
    for (const box of boxes) {
      if (visible) hidden.delete(box.value)
      else hidden.add(box.value)
      box.checked = visible
    }
    this.changed = true
    this.updateCount(this.kind)
    try {
      localStorage.setItem(storageKey, JSON.stringify({items: [...this.hidden.items], styles: [...this.hidden.styles]}))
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
