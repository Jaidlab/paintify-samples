import type {IndexedModel} from './sheet.ts'

type Choice = {id: string; label: string; hasShots: boolean; thumbnail?: string}
export type VisibilityLists = Record<'items' | 'styles' | 'models', Choice[]>

/** Index populated cells in the checked models; empty arrays are not saved shots. */
export function populatedChoices(models: IndexedModel[]) {
  const items = new Set<string>()
  const byStyle = new Map<string, Set<string>>()
  for (const model of models) for (const row of model.rows) for (const [style, shots] of Object.entries(row.cells)) {
    if (!shots.length) continue
    items.add(row.id)
    if (!byStyle.has(style)) byStyle.set(style, new Set())
    byStyle.get(style)!.add(row.id)
  }
  return {items, byStyle}
}

export function visibilityLists(models: IndexedModel[], styleName: (id: string) => string): VisibilityLists {
  const populated = populatedChoices(models)
  const rows = new Map(models.flatMap(model => model.rows.map(row => [row.id, row] as const)))
  const styles = new Set(models.flatMap(model => model.styles))
  return {
    models: models.map(({id, shots}) => ({id, label: `${id} (${shots.length} ${shots.length === 1 ? 'shot' : 'shots'})`, hasShots: shots.length > 0})),
    items: Array.from(rows.values(), row => ({id: row.id, label: row.title, thumbnail: row.thumbnail, hasShots: populated.items.has(row.id)})),
    styles: Array.from(styles, id => ({id, label: styleName(id), hasShots: populated.byStyle.has(id)})),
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

  isVisible(id: string, populated: ReadonlySet<string> = this.populated) { return this.overrides.get(id) ?? populated.has(id) }
  setVisible(id: string, value: boolean) { this.overrides.set(id, value) }
  toJSON() { return Object.fromEntries(this.overrides) }
}
