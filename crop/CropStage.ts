import type {CropPreset, Dimensions} from '../src/lib/crop/geometry.ts'

import {defaultPreset, moveBy, moveTo, rectangle, resizeBy} from '../src/lib/crop/geometry.ts'
import {element} from './dom.ts'

export class CropStage {
  dimensions?: Dimensions
  private drag?: {
    id: number
    preset: CropPreset
    resize: boolean
    x: number
    y: number
  }
  private readonly frame = element('frame')
  private preset = defaultPreset()
  private readonly preview = element<HTMLCanvasElement>('preview')
  private readonly source = element<HTMLCanvasElement>('source')
  private readonly surface = element('surface')
  private snap = false

  constructor(private readonly change: (preset: CropPreset) => void) {
    this.surface.addEventListener('pointerdown', event => this.startDrag(event))
    this.surface.addEventListener('pointermove', event => this.moveDrag(event))
    this.surface.addEventListener('lostpointercapture', () => {
      this.drag = undefined
    })
    this.surface.addEventListener('keydown', event => {
      if (!this.dimensions || event.altKey || event.ctrlKey || event.metaKey) {
        return
      }
      const arrows: Partial<Record<string, [number, number]>> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      }
      const step = arrows[event.key]
      if (!step) {
        return
      }
      event.preventDefault()
      const by = event.shiftKey ? 10 : 1
      const dx = step[0] * by
      const dy = step[1] * by
      if (this.snap) {
        this.change(moveBy(this.dimensions, this.preset, dx, dy, 'percent'))
      } else {
        const box = rectangle(this.dimensions, this.preset)
        this.change(moveTo(this.dimensions, this.preset, box.x + dx, box.y + dy))
      }
    })
  }

  draw(preset: CropPreset, snap: boolean) {
    this.preset = preset
    this.snap = snap
    if (!this.dimensions) {
      return
    }
    const {width, height} = this.dimensions
    const box = rectangle(this.dimensions, preset)
    Object.assign(this.frame.style, {
      left: `${100 * box.x / width}%`,
      top: `${100 * box.y / height}%`,
      width: `${100 * box.width / width}%`,
      height: `${100 * box.height / height}%`,
    })
    this.preview.hidden = !box.width || !box.height
    element('pixels').textContent = this.preview.hidden ? 'Empty crop – increase the size or change the ratio.' : `${box.width} × ${box.height} px · x ${box.x}, y ${box.y}`
    if (!this.preview.hidden) {
      const scale = Math.min(240 / box.width, 160 / box.height)
      this.preview.width = Math.max(1, Math.round(box.width * scale))
      this.preview.height = Math.max(1, Math.round(box.height * scale))
      this.preview.getContext('2d')!.drawImage(this.source, box.x, box.y, box.width, box.height, 0, 0, this.preview.width, this.preview.height)
    }
    return box
  }

  show(bitmap: ImageBitmap, filename: string) {
    this.drag = undefined
    const {width, height} = bitmap
    this.dimensions = {
      width,
      height,
    }
    this.source.width = width
    this.source.height = height
    this.source.getContext('bitmaprenderer')!.transferFromImageBitmap(bitmap)
    this.surface.style.setProperty('--aspect', String(width / height))
    this.surface.hidden = false
    element('empty').hidden = true
    element('filename').textContent = filename
    element('dimensions').textContent = `${width} × ${height} px`
  }

  private moveDrag(event: PointerEvent) {
    const drag = this.drag
    if (!this.dimensions || event.pointerId !== drag?.id) {
      return
    }
    const bounds = this.surface.getBoundingClientRect()
    const dx = (event.clientX - drag.x) * this.dimensions.width / bounds.width
    const dy = (event.clientY - drag.y) * this.dimensions.height / bounds.height
    this.change(drag.resize ? resizeBy(this.dimensions, drag.preset, dx, dy, this.snap) : moveBy(this.dimensions, drag.preset, dx, dy))
  }

  private startDrag(event: PointerEvent) {
    if (!this.dimensions || !event.isPrimary || event.button !== 0) {
      return
    }
    event.preventDefault()
    this.surface.focus({preventScroll: true})
    const box = rectangle(this.dimensions, this.preset)
    if (!this.frame.contains(event.target as Node)) {
      const bounds = this.surface.getBoundingClientRect()
      const x = (event.clientX - bounds.left) / bounds.width * this.dimensions.width
      const y = (event.clientY - bounds.top) / bounds.height * this.dimensions.height
      this.change(moveTo(this.dimensions, this.preset, x - box.width / 2, y - box.height / 2))
    }
    this.drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      preset: this.preset,
      resize: event.target === element('handle'),
    }
    this.surface.setPointerCapture(event.pointerId)
  }
}
