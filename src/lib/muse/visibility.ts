import type {MuseCatalog} from './catalog.ts'

type Choice = {id: string; label: string; hasShots: boolean}
export type VisibilityLists = Record<'items' | 'styles', Choice[]>

export function visibilityLists({rows, styles}: MuseCatalog, styleName: (id: string) => string): VisibilityLists {
  return {
    items: rows.map(row => ({id: row.id, label: row.title, hasShots: styles.some(style => row.cells[style]?.length)})),
    styles: styles.map(id => ({id, label: styleName(id), hasShots: rows.some(row => row.cells[id]?.length)})),
  }
}

/** Untouched choices follow the catalog; explicit choices survive changes in shot counts. */
export class VisibilitySelection {
  private readonly populated = new Set<string>()
  private readonly overrides = new Map<string, boolean>()

  constructor(choices: Choice[], saved?: unknown) {
    for (const {id, hasShots} of choices) {
      if (hasShots) this.populated.add(id)
      if (Array.isArray(saved)) {
        // The v1 list stored only explicit exclusions, never explicit inclusions.
        if (saved.includes(id)) this.setVisible(id, false)
      } else if (saved && typeof saved === 'object' && Object.hasOwn(saved, id)) {
        const value = (saved as Record<string, unknown>)[id]
        if (typeof value === 'boolean') this.setVisible(id, value)
      }
    }
  }

  isVisible(id: string) { return this.overrides.get(id) ?? this.populated.has(id) }
  setVisible(id: string, value: boolean) { this.overrides.set(id, value) }
  toJSON() { return Object.fromEntries(this.overrides) }
}
