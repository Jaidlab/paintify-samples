import type {ReviewRow} from './catalog.ts'

/** Step through the shots of one corpus item, in catalog column order. */
export function cycleShot(row: ReviewRow, styles: string[], style: string, index: number, direction: -1 | 1, locked: boolean) {
  const length = row.cells[style]!.length
  const next = index + direction
  if (next >= 0 && next < length) return {style, index: next}
  if (!locked) {
    const populated = styles.filter(column => row.cells[column]?.length)
    const column = populated.indexOf(style)
    style = populated[(column + direction + populated.length) % populated.length]!
  }
  return {style, index: direction === 1 ? 0 : row.cells[style]!.length - 1}
}
