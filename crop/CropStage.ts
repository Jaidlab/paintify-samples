import type {Box, CropPreset, Dimensions} from '../src/lib/crop/geometry.ts'

import {cropProblem, defaultPreset, edgePadding, maxRadius, moveBy, moveTo, overflows, rectangle, resizeBy} from '../src/lib/crop/geometry.ts'
import {element} from './dom.ts'

/** Draw a box of the source like the generation input: pixels past the edges repeat the nearest edge pixels. */
function drawPadded(context: CanvasRenderingContext2D, source: HTMLCanvasElement, dimensions: Dimensions, box: Box, scale: number) {
  const {region, left, right, top, bottom} = edgePadding(dimensions, box)
  const columns = [[region.x, 1, 0, left], [region.x, region.width, left, region.width], [region.x + region.width - 1, 1, left + region.width, right]]
  const rows = [[region.y, 1, 0, top], [region.y, region.height, top, region.height], [region.y + region.height - 1, 1, top + region.height, bottom]]
  for (const [sx, sw, dx, dw] of columns) {
    for (const [sy, sh, dy, dh] of rows) {
      if (!dw || !dh) continue
      // Stretching a single edge row or column must not blend in its inner neighbor.
      context.imageSmoothingEnabled = sw > 1 && sh > 1
      context.drawImage(source, sx, sy, sw, sh, dx * scale, dy * scale, dw * scale, dh * scale)
    }
  }
}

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
  /** The usable crop currently shown in the output preview. */
  private box?: Box
  private readonly preview = element<HTMLCanvasElement>('preview')
  private readonly proof = element('proof')
  private readonly source = element<HTMLCanvasElement>('source')
  private readonly surface = element('surface')
  private snap = false
  /** The image plus any crop overflow, in source pixels. Frozen while dragging so the stage never rescales under the pointer. */
  private view?: Box

  constructor(private readonly change: (preset: CropPreset) => void) {
    new ResizeObserver(() => this.paintPreview()).observe(this.proof)
    this.surface.addEventListener('pointerdown', event => this.startDrag(event))
    this.surface.addEventListener('pointermove', event => this.moveDrag(event))
    this.surface.addEventListener('lostpointercapture', () => {
      this.drag = undefined
      this.draw(this.preset, this.snap)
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
    const problem = cropProblem(this.dimensions, box)
    if (!this.drag || !this.view) {
      // An unusable crop doesn’t shrink the image to a speck.
      const x = problem ? 0 : Math.min(0, box.x)
      const y = problem ? 0 : Math.min(0, box.y)
      this.view = {
        x,
        y,
        width: (problem ? width : Math.max(width, box.x + box.width)) - x,
        height: (problem ? height : Math.max(height, box.y + box.height)) - y,
      }
      this.surface.style.setProperty('--aspect', String(this.view.width / this.view.height))
    }
    const view = this.view
    const place = (target: HTMLElement, area: Box) => Object.assign(target.style, {
      left: `${100 * (area.x - view.x) / view.width}%`,
      top: `${100 * (area.y - view.y) / view.height}%`,
      width: `${100 * area.width / view.width}%`,
      height: `${100 * area.height / view.height}%`,
    })
    place(this.source, {x: 0, y: 0, width, height})
    place(this.frame, box)
    this.preview.hidden = Boolean(problem)
    element('pixels').textContent = {
      empty: 'Empty crop',
      oversized: `${box.width} × ${box.height} px exceeds ${maxRadius}% of the long edge`,
      none: `${box.width} × ${box.height} px · x ${box.x}, y ${box.y}${overflows(this.dimensions, box) ? ' · edge-padded' : ''}`,
    }[problem ?? 'none']
    this.box = problem ? undefined : box
    this.paintPreview()
    return box
  }

  /** Fill the output column, but never allocate more backing pixels than the crop has. */
  private paintPreview() {
    const box = this.box
    if (!box || !this.dimensions) return
    const style = getComputedStyle(this.proof)
    const width = this.proof.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    const height = this.proof.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
    if (width <= 0 || height <= 0) return
    const fit = Math.min(width / box.width, height / box.height)
    const scale = Math.min(1, fit * devicePixelRatio)
    this.preview.width = Math.max(1, Math.round(box.width * scale))
    this.preview.height = Math.max(1, Math.round(box.height * scale))
    this.preview.style.width = `${box.width * fit}px`
    this.preview.style.height = `${box.height * fit}px`
    const context = this.preview.getContext('2d')!
    context.clearRect(0, 0, this.preview.width, this.preview.height)
    drawPadded(context, this.source, this.dimensions, box, this.preview.width / box.width)
  }

  show(bitmap: ImageBitmap, filename: string) {
    this.drag = undefined
    this.view = undefined
    const {width, height} = bitmap
    this.dimensions = {
      width,
      height,
    }
    this.source.width = width
    this.source.height = height
    this.source.getContext('bitmaprenderer')!.transferFromImageBitmap(bitmap)
    this.surface.hidden = false
    element('empty').hidden = true
    element('filename').textContent = filename
    element('dimensions').textContent = `${width} × ${height} px`
  }

  /** Map a client position into source pixels through the current view. */
  private toSource(clientX: number, clientY: number) {
    const bounds = this.surface.getBoundingClientRect()
    const view = this.view!
    return {
      x: view.x + (clientX - bounds.left) / bounds.width * view.width,
      y: view.y + (clientY - bounds.top) / bounds.height * view.height,
    }
  }

  private moveDrag(event: PointerEvent) {
    const drag = this.drag
    if (!this.dimensions || event.pointerId !== drag?.id) {
      return
    }
    const start = this.toSource(drag.x, drag.y)
    const now = this.toSource(event.clientX, event.clientY)
    const dx = now.x - start.x
    const dy = now.y - start.y
    this.change(drag.resize ? resizeBy(this.dimensions, drag.preset, dx, dy, this.snap) : moveBy(this.dimensions, drag.preset, dx, dy))
  }

  private startDrag(event: PointerEvent) {
    if (!this.dimensions || !this.view || !event.isPrimary || event.button !== 0) {
      return
    }
    event.preventDefault()
    this.surface.focus({preventScroll: true})
    const box = rectangle(this.dimensions, this.preset)
    if (!this.frame.contains(event.target as Node)) {
      const {x, y} = this.toSource(event.clientX, event.clientY)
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
