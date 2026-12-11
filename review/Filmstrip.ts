import type {ReviewRow} from '../src/lib/review/catalog.ts'

import {thumbUrl} from '../src/lib/review/catalog.ts'

// Scroll the strip, never the dialog or the matrix behind it.
const scrollOptions = {block: 'nearest', inline: 'nearest', container: 'nearest', behavior: 'instant'} as const

export class Filmstrip {
  private row?: ReviewRow
  private styles: readonly string[] = []
  private readonly buttons = new Map<string, HTMLButtonElement[]>()
  private current?: HTMLButtonElement

  constructor(private readonly strip: HTMLElement, private readonly styleName: (style: string) => string, private readonly jump: (row: ReviewRow, style: string, index: number) => void) {}

  clear() {
    this.strip.replaceChildren()
    this.buttons.clear()
    this.row = undefined
    this.current = undefined
  }

  private build(row: ReviewRow, styles: readonly string[]) {
    this.clear()
    this.row = row
    this.styles = styles
    const groups = document.createDocumentFragment()
    for (const style of styles) {
      const shots = row.cells[style]
      if (!shots?.length) continue
      const group = document.createElement('div')
      group.setAttribute('role', 'group')
      const name = this.styleName(style)
      group.ariaLabel = name
      const buttons = shots.map((shot, index) => {
        const frame = document.createElement('button')
        frame.tabIndex = -1
        frame.title = frame.ariaLabel = `${name} · Shot ${index + 1} / ${shots.length}`
        const img = document.createElement('img')
        img.alt = ''
        img.loading = 'lazy'
        img.decoding = 'async'
        img.src = thumbUrl(shot)
        const number = document.createElement('span')
        number.textContent = String(index + 1)
        frame.append(img, number)
        frame.onclick = () => this.jump(row, style, index)
        return frame
      })
      this.buttons.set(style, buttons)
      group.append(...buttons)
      groups.append(group)
    }
    this.strip.append(groups)
  }

  update(row: ReviewRow, styles: readonly string[], style: string, index: number, presented: boolean) {
    const hadFocus = this.strip.contains(document.activeElement)
    if (row !== this.row || styles.length !== this.styles.length || styles.some((s, i) => s !== this.styles[i])) this.build(row, styles)
    const next = this.buttons.get(style)![index]!
    if (this.current !== next) {
      if (this.current) {
        this.current.ariaCurrent = null
        this.current.tabIndex = -1
      }
      this.current = next
      next.tabIndex = 0
      if (hadFocus) next.focus({preventScroll: true})
      next.scrollIntoView(scrollOptions)
    }
    next.ariaCurrent = presented ? 'true' : null
  }
}
