import {clamp, fitComparisonScale, getComparisonTransform, getComparisonZoomCenter, positive} from './geometry.ts'
import type {ComparisonPoint, ComparisonSize, ComparisonTransform} from './geometry.ts'

export type ComparisonMode = 'side' | 'wipe' | 'toggle'
export type ComparisonBackground = 'checker' | 'dark' | 'light'

export interface ComparisonImage {
  url: string
  width: number
  height: number
  label?: string
}

export interface ComparisonState {
  /** Suggested image CSS pixels per source pixel, or current when alone. */
  zoom: number
  mode: ComparisonMode
  loading: boolean
  error?: string
  /** True at the unmodified, independently fitted view. */
  fit?: boolean
}

interface ImageItem extends ComparisonSize {
  source: ComparisonImage
  element?: HTMLImageElement
  loading: boolean
  error?: string
}

interface ImageSlot {
  host: HTMLDivElement
  plane: HTMLDivElement
  label: HTMLDivElement
  meta: HTMLSpanElement
  status: HTMLDivElement
}

interface PanGesture {
  pointerId: number
  viewport: HTMLDivElement
  item: ImageItem
  origin: ComparisonPoint
  center: ComparisonPoint
  width: number
  height: number
}

interface ViewReference {
  viewport: HTMLDivElement
  item: ImageItem
}

const styleText = `
.pc-stage {
  --pc-edge: var(--edge, #3b4139);
  --pc-text: var(--text, #eef1e8);
  --pc-soft: var(--soft, #aab4a5);
  --pc-accent: var(--lime, #d7ed9f);
  position: relative; width: 100%; height: 100%; min-width: 0; min-height: 180px;
  overflow: hidden; color: var(--pc-text); font: inherit; isolation: isolate;
}
.pc-stage *, .pc-stage *::before, .pc-stage *::after { box-sizing: border-box; }
.pc-stage [hidden] { display: none !important; }
.pc-stage .pc-side { position: absolute; inset: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 1px; background: var(--pc-edge); }
.pc-stage .pc-side[data-single="true"] { grid-template-columns: minmax(0, 1fr); }
.pc-stage .pc-viewport { position: relative; min-width: 0; min-height: 0; overflow: hidden; cursor: grab; touch-action: none; outline: none; }
.pc-stage .pc-viewport:focus-visible { box-shadow: inset 0 0 0 3px var(--pc-accent); z-index: 3; }
.pc-stage.pc-panning .pc-viewport { cursor: grabbing; }
.pc-stage .pc-overlay { position: absolute; inset: 0; }
.pc-stage .pc-layer, .pc-stage .pc-plane { position: absolute; inset: 0; overflow: hidden; }
.pc-stage .pc-plane { pointer-events: none; }
.pc-stage .pc-image { position: absolute; left: 0; top: 0; margin: 0; padding: 0; border: 0; max-width: none; max-height: none; transform-origin: 0 0; user-select: none; pointer-events: none; image-rendering: auto; }
.pc-stage[data-pixelated="true"] .pc-image { image-rendering: pixelated; }
.pc-stage[data-background="checker"] .pc-surface {
  background-color: #343a34;
  background-image: linear-gradient(45deg, #293029 25%, transparent 25%), linear-gradient(-45deg, #293029 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #293029 75%), linear-gradient(-45deg, transparent 75%, #293029 75%);
  background-size: 24px 24px; background-position: 0 0, 0 12px, 12px -12px, -12px 0;
}
.pc-stage[data-background="dark"] .pc-surface { background: #111510; }
.pc-stage[data-background="light"] .pc-surface { background: #f3f2ed; }
.pc-stage .pc-label { position: absolute; z-index: 2; top: 12px; left: 12px; max-width: calc(100% - 24px); display: flex; flex-direction: column; gap: 3px; padding: 7px 10px; border: 1px solid #ffffff20; border-radius: 8px; background: #151a16e8; color: #eef1e8; font-size: 12px; line-height: 1.25; pointer-events: none; box-shadow: 0 2px 12px #0002; }
.pc-stage .pc-label-title { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-weight: 650; }
.pc-stage .pc-label-meta { color: #b6bfb2; font-size: 10px; font-variant-numeric: tabular-nums; }
.pc-stage .pc-layer-suggested .pc-label { left: auto; right: 12px; text-align: right; }
.pc-stage .pc-status { position: absolute; inset: 0; z-index: 1; display: flex; align-items: center; justify-content: center; padding: 70px 24px 44px; text-align: center; pointer-events: none; }
.pc-stage .pc-status-message { max-width: 360px; padding: 14px 18px; border: 1px solid #ffffff20; border-radius: 10px; background: #151a16ed; color: #d3dacd; font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
.pc-stage .pc-status[data-error="true"] .pc-status-message { border-color: #e5a48766; color: #ffd2be; }
.pc-stage .pc-empty-badge { position: absolute; bottom: 12px; left: 12px; z-index: 2; padding: 6px 9px; border-radius: 7px; background: #151a16e8; color: #c4cdbd; font-size: 11px; pointer-events: none; }
.pc-stage .pc-wipe { position: absolute; z-index: 5; top: 0; bottom: 0; width: 40px; margin-left: -20px; cursor: ew-resize; touch-action: none; outline: none; }
.pc-stage .pc-wipe-line { position: absolute; top: 0; bottom: 0; left: 19px; width: 2px; background: #e7f4d0; box-shadow: 0 0 0 1px #111a; pointer-events: none; }
.pc-stage .pc-wipe-thumb { position: absolute; top: 50%; left: 3px; width: 34px; height: 44px; margin-top: -22px; display: flex; align-items: center; justify-content: center; gap: 5px; border: 1px solid #d7ed9f; border-radius: 10px; background: #1a2119; color: #e5f4ce; font-size: 19px; line-height: 1; box-shadow: 0 2px 14px #0007; pointer-events: none; }
.pc-stage .pc-wipe:focus-visible .pc-wipe-thumb { outline: 3px solid #fff; outline-offset: 3px; }
.pc-stage .pc-wipe[data-edge="start"] .pc-wipe-thumb { left: 20px; }
.pc-stage .pc-wipe[data-edge="end"] .pc-wipe-thumb { left: -14px; }
.pc-stage .pc-peek-button { position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%); z-index: 5; min-height: 34px; padding: 7px 13px; border: 1px solid #d7ed9f66; border-radius: 8px; color: #eef1e8; background: #171d17ed; font: inherit; font-size: 12px; white-space: nowrap; cursor: pointer; }
.pc-stage .pc-peek-button:hover { background: #303c29; }
.pc-stage .pc-peek-button:focus-visible { outline: 3px solid var(--pc-accent); outline-offset: 2px; }
@media (max-width: 620px) {
  .pc-stage .pc-label { top: 8px; left: 8px; max-width: calc(100% - 16px); padding: 6px 7px; font-size: 11px; }
  .pc-stage .pc-layer-suggested .pc-label { right: 8px; }
  .pc-stage .pc-label-meta { font-size: 9px; }
}
`

/**
 * Full-resolution native-image comparison.
 *
 * Numeric zoom is CSS pixels per source pixel. Fit computes each image's contain
 * scale separately; wheel zoom from Fit scales those fits proportionally. Pan
 * shares normalized source coordinates, while each image is bounded to its frame.
 * No canvas resampling, raster conversion, or image stretching is performed.
 */
export class ComparisonStage {
  private readonly style: HTMLStyleElement
  private readonly shell: HTMLDivElement
  private readonly side: HTMLDivElement
  private readonly overlay: HTMLDivElement
  private readonly currentSlot: ImageSlot
  private readonly suggestedSlot: ImageSlot
  private readonly overlayCurrent: ImageSlot
  private readonly overlaySuggested: ImageSlot
  private readonly wipeHandle: HTMLDivElement
  private readonly peekButton: HTMLButtonElement
  private readonly emptyBadge: HTMLDivElement
  private readonly listeners = new AbortController()
  private readonly observer: ResizeObserver
  private loadController?: AbortController
  private current?: ImageItem
  private suggested?: ImageItem
  private mode: ComparisonMode = 'side'
  private zoomKind: 'fit' | 'absolute' = 'fit'
  private zoomValue = 1
  private center: ComparisonPoint = {x: 0.5, y: 0.5}
  private wipe = 50
  private peeking = false
  private pan?: PanGesture
  private wipePointer?: number
  private peekPointer?: number
  private loadVersion = 0
  private frame = 0
  private destroyed = false
  private lastState?: ComparisonState

  constructor(
    private readonly root: HTMLElement,
    private readonly onStateChange?: (state: ComparisonState) => void,
  ) {
    this.style = this.element('style')
    this.style.textContent = styleText
    this.shell = this.element('div', 'pc-stage')
    this.shell.dataset.background = 'checker'
    this.shell.dataset.pixelated = 'false'
    this.side = this.element('div', 'pc-side')
    this.currentSlot = this.makeSlot('pc-viewport pc-surface', 'current')
    this.suggestedSlot = this.makeSlot('pc-viewport pc-surface', 'suggested')
    this.side.append(this.currentSlot.host, this.suggestedSlot.host)
    this.overlay = this.element('div', 'pc-viewport pc-overlay pc-surface')
    this.makeViewport(this.overlay, 'overlay')
    this.overlayCurrent = this.makeSlot('pc-layer pc-surface', 'current', false)
    this.overlaySuggested = this.makeSlot('pc-layer pc-layer-suggested pc-surface', 'suggested', false)
    this.wipeHandle = this.element('div', 'pc-wipe')
    this.wipeHandle.tabIndex = 0
    this.wipeHandle.setAttribute('role', 'slider')
    this.wipeHandle.setAttribute('aria-label', 'Comparison divider: current on the left, suggested on the right')
    this.wipeHandle.setAttribute('aria-orientation', 'horizontal')
    this.wipeHandle.setAttribute('aria-valuemin', '0')
    this.wipeHandle.setAttribute('aria-valuemax', '100')
    const line = this.element('div', 'pc-wipe-line')
    const thumb = this.element('div', 'pc-wipe-thumb')
    thumb.textContent = '‹ ›'
    thumb.setAttribute('aria-hidden', 'true')
    this.wipeHandle.append(line, thumb)
    this.peekButton = this.element('button', 'pc-peek-button')
    this.peekButton.type = 'button'
    this.peekButton.textContent = 'Hold for current'
    this.peekButton.setAttribute('aria-pressed', 'false')
    this.overlay.append(this.overlayCurrent.host, this.overlaySuggested.host, this.wipeHandle, this.peekButton)
    this.emptyBadge = this.element('div', 'pc-empty-badge')
    this.emptyBadge.textContent = 'No suggested replacement'
    this.currentSlot.host.append(this.emptyBadge)
    this.shell.append(this.side, this.overlay)
    this.root.replaceChildren(this.style, this.shell)
    this.listen()
    this.observer = new ResizeObserver(() => this.scheduleRender())
    this.observer.observe(this.root)
    this.scheduleRender()
  }

  async setImages(current: ComparisonImage, candidate?: ComparisonImage): Promise<void> {
    if (this.destroyed) return
    const version = ++this.loadVersion
    this.loadController?.abort()
    this.releaseImages()
    this.loadController = new AbortController()
    const signal = this.loadController.signal
    this.current = this.makeItem(current)
    this.suggested = candidate ? this.makeItem(candidate) : undefined
    this.resetCamera()
    this.releasePeekPointer()
    this.peeking = false
    this.render()
    await Promise.all([this.current, this.suggested].filter((item): item is ImageItem => Boolean(item)).map(async item => {
      try {
        const image = await this.loadImage(item.source, signal)
        if (this.destroyed || version !== this.loadVersion || signal.aborted) return
        item.element = image
        item.width = positive(item.source.width, image.naturalWidth)
        item.height = positive(item.source.height, image.naturalHeight)
        image.style.width = item.width + 'px'
        image.style.height = item.height + 'px'
      } catch (error) {
        if (this.destroyed || version !== this.loadVersion || signal.aborted) return
        item.error = error instanceof Error ? error.message : 'The image could not be decoded.'
      } finally {
        if (!this.destroyed && version === this.loadVersion && !signal.aborted) {
          item.loading = false
          this.render()
        }
      }
    }))
  }

  setMode(mode: ComparisonMode): void {
    if (this.destroyed || !['side', 'wipe', 'toggle'].includes(mode) || mode === this.mode) return
    this.mode = mode
    this.releasePeekPointer()
    this.peeking = false
    this.resetCamera()
    this.render()
  }

  setZoom(value: number | 'fit' | 'actual'): void {
    if (this.destroyed) return
    this.endGestures()
    if (value === 'fit') {
      this.resetCamera()
    } else {
      const zoom = value === 'actual' ? 1 : value
      if (!Number.isFinite(zoom) || zoom <= 0) return
      this.zoomKind = 'absolute'
      this.zoomValue = clamp(zoom, 0.001, 64)
      const reference = this.defaultReference()
      if (reference) this.center = this.transform(reference).center
    }
    this.render()
  }

  reset(): void {
    if (this.destroyed) return
    this.resetCamera()
    this.releasePeekPointer()
    this.peeking = false
    this.render()
  }

  setPixelated(pixelated: boolean): void {
    if (this.destroyed) return
    this.shell.dataset.pixelated = String(pixelated)
  }

  setBackground(background: ComparisonBackground): void {
    if (this.destroyed || !['checker', 'dark', 'light'].includes(background)) return
    this.shell.dataset.background = background
  }

  setWipe(value: number): void {
    if (this.destroyed || !Number.isFinite(value)) return
    this.wipe = clamp(value, 0, 100)
    this.render()
  }

  peekCurrent(peek: boolean): void {
    if (this.destroyed || this.peeking === peek) return
    this.peeking = peek && Boolean(this.suggested) && this.mode === 'toggle'
    this.render()
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    ++this.loadVersion
    this.loadController?.abort()
    this.listeners.abort()
    this.observer.disconnect()
    this.endGestures()
    this.releasePeekPointer()
    if (this.frame) cancelAnimationFrame(this.frame)
    this.releaseImages()
    this.shell.remove()
    this.style.remove()
  }

  private element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
    const element = this.root.ownerDocument.createElement(tag)
    if (className) element.className = className
    return element
  }

  private makeViewport(viewport: HTMLDivElement, name: string): void {
    viewport.tabIndex = 0
    viewport.dataset.viewport = name
    viewport.setAttribute('role', 'group')
    viewport.setAttribute('aria-label', name === 'overlay'
      ? 'Image comparison. Wheel to zoom, drag or arrow keys to pan, double-click or 0 to fit, 1 for actual size.'
      : (name === 'current' ? 'Current' : 'Suggested') + ' image. Wheel to zoom, drag or arrow keys to pan, double-click or 0 to fit, 1 for actual size.')
  }

  private makeSlot(className: string, name: string, viewport = true): ImageSlot {
    const host = this.element('div', className)
    if (viewport) this.makeViewport(host, name)
    const plane = this.element('div', 'pc-plane')
    const label = this.element('div', 'pc-label')
    const title = this.element('span', 'pc-label-title')
    const meta = this.element('span', 'pc-label-meta')
    label.append(title, meta)
    const status = this.element('div', 'pc-status')
    status.setAttribute('role', 'status')
    status.setAttribute('aria-live', 'polite')
    status.append(this.element('div', 'pc-status-message'))
    host.append(plane, label, status)
    return {host, plane, label, meta, status}
  }

  private makeItem(source: ComparisonImage): ImageItem {
    return {source: {...source}, width: positive(source.width), height: positive(source.height), loading: true}
  }

  private loadImage(source: ComparisonImage, signal: AbortSignal): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      if (!source.url?.trim()) {
        reject(new Error('No image URL is available.'))
        return
      }
      const image = this.element('img', 'pc-image')
      image.alt = source.label || 'Comparison image'
      image.draggable = false
      image.decoding = 'async'
      image.loading = 'eager'
      let settled = false
      let decoding = false
      const cleanup = () => {
        image.onload = null
        image.onerror = null
        signal.removeEventListener('abort', abort)
      }
      const fail = (error: Error) => {
        if (settled) return
        settled = true
        cleanup()
        image.removeAttribute('src')
        reject(error)
      }
      const abort = () => fail(new DOMException('Image selection changed.', 'AbortError'))
      image.onerror = () => fail(new Error('The image could not be loaded. Check the source file or connection.'))
      image.onload = async () => {
        if (settled || decoding) return
        decoding = true
        try {
          await image.decode()
          if (settled || signal.aborted) return
          if (!image.naturalWidth || !image.naturalHeight) throw new Error('The image has no usable dimensions.')
          settled = true
          cleanup()
          resolve(image)
        } catch {
          fail(new Error('The image could not be decoded by this browser.'))
        }
      }
      signal.addEventListener('abort', abort, {once: true})
      if (signal.aborted) {
        abort()
        return
      }
      image.src = source.url
    })
  }

  private releaseImages(): void {
    for (const item of [this.current, this.suggested]) {
      item?.element?.remove()
      item?.element?.removeAttribute('src')
    }
  }

  private listen(): void {
    const options = {signal: this.listeners.signal}
    this.shell.addEventListener('wheel', event => this.onWheel(event), {...options, passive: false})
    this.shell.addEventListener('pointerdown', event => this.onPanStart(event), options)
    this.shell.addEventListener('pointermove', event => this.onPanMove(event), options)
    this.shell.addEventListener('pointerup', event => {
      if (this.pan?.pointerId === event.pointerId) this.endPan()
    }, options)
    this.shell.addEventListener('pointercancel', () => this.endGestures(), options)
    this.shell.addEventListener('lostpointercapture', event => {
      if (this.pan?.pointerId === event.pointerId) this.endPan()
      if (this.wipePointer === event.pointerId) this.wipePointer = undefined
    }, options)
    this.shell.addEventListener('dblclick', event => {
      if ((event.target as Element).closest('.pc-wipe, button')) return
      this.reset()
    }, options)
    this.shell.addEventListener('keydown', event => this.onKeyDown(event), options)
    this.wipeHandle.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !this.suggested) return
      event.stopPropagation()
      event.preventDefault()
      this.endGestures()
      this.wipePointer = event.pointerId
      this.wipeHandle.focus({preventScroll: true})
      this.wipeHandle.setPointerCapture(event.pointerId)
      this.wipeAt(event.clientX)
    }, options)
    this.wipeHandle.addEventListener('pointermove', event => {
      if (event.pointerId === this.wipePointer) this.wipeAt(event.clientX)
    }, options)
    this.wipeHandle.addEventListener('pointerup', event => {
      if (event.pointerId === this.wipePointer) this.endWipe()
    }, options)
    this.wipeHandle.addEventListener('keydown', event => {
      let value = this.wipe
      const step = event.shiftKey ? 5 : 1
      if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') value -= step
      else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') value += step
      else if (event.key === 'Home') value = 0
      else if (event.key === 'End') value = 100
      else if (event.key === 'PageDown') value -= 10
      else if (event.key === 'PageUp') value += 10
      else return
      event.preventDefault()
      event.stopPropagation()
      this.setWipe(value)
    }, options)
    this.peekButton.addEventListener('pointerdown', event => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      this.peekButton.focus({preventScroll: true})
      this.peekPointer = event.pointerId
      this.peekButton.setPointerCapture(event.pointerId)
      this.peekCurrent(true)
    }, options)
    const stopPeek = () => {
      this.releasePeekPointer()
      this.peekCurrent(false)
    }
    this.peekButton.addEventListener('pointerup', event => {
      if (event.pointerId === this.peekPointer) stopPeek()
    }, options)
    this.peekButton.addEventListener('pointercancel', stopPeek, options)
    this.peekButton.addEventListener('lostpointercapture', event => {
      if (event.pointerId === this.peekPointer) stopPeek()
    }, options)
    this.peekButton.addEventListener('blur', stopPeek, options)
    // Native button focus is accessible on mobile and from Tab. Hold either key.
    this.peekButton.addEventListener('keydown', event => {
      if (event.code !== 'Space' && event.key !== 'Enter') return
      event.preventDefault()
      event.stopPropagation()
      this.peekCurrent(true)
    }, options)
    this.peekButton.addEventListener('keyup', event => {
      if (event.code !== 'Space' && event.key !== 'Enter') return
      event.preventDefault()
      event.stopPropagation()
      stopPeek()
    }, options)
    this.peekButton.addEventListener('click', event => event.preventDefault(), options)
    window.addEventListener('blur', () => {
      this.releasePeekPointer()
      this.endGestures()
      this.peekCurrent(false)
    }, options)
    this.root.ownerDocument.addEventListener('visibilitychange', () => {
      if (this.root.ownerDocument.hidden) {
        this.releasePeekPointer()
        this.endGestures()
        this.peekCurrent(false)
      }
    }, options)
  }

  private resetCamera(): void {
    this.endGestures()
    this.zoomKind = 'fit'
    this.zoomValue = 1
    this.center = {x: 0.5, y: 0.5}
  }

  private endPan(): void {
    const gesture = this.pan
    this.pan = undefined
    this.shell.classList.remove('pc-panning')
    if (gesture?.viewport.hasPointerCapture(gesture.pointerId)) gesture.viewport.releasePointerCapture(gesture.pointerId)
  }

  private endWipe(): void {
    const pointer = this.wipePointer
    this.wipePointer = undefined
    if (pointer !== undefined && this.wipeHandle.hasPointerCapture(pointer)) this.wipeHandle.releasePointerCapture(pointer)
  }

  private releasePeekPointer(): void {
    const pointer = this.peekPointer
    this.peekPointer = undefined
    if (pointer !== undefined && this.peekButton.hasPointerCapture(pointer)) this.peekButton.releasePointerCapture(pointer)
  }

  private endGestures(): void {
    this.endPan()
    this.endWipe()
  }

  private viewportSize(viewport: HTMLDivElement): ComparisonSize {
    return {width: viewport.clientWidth, height: viewport.clientHeight}
  }

  private scale(item: ImageItem, viewport: HTMLDivElement): number {
    return this.zoomKind === 'fit'
      ? fitComparisonScale(item, this.viewportSize(viewport)) * this.zoomValue
      : this.zoomValue
  }

  private transform(reference: ViewReference): ComparisonTransform {
    return getComparisonTransform(reference.item, this.viewportSize(reference.viewport), this.scale(reference.item, reference.viewport), this.center)
  }

  private defaultReference(): ViewReference | undefined {
    const item = this.suggested ?? this.current
    if (!item) return
    return {
      item,
      viewport: this.suggested && this.mode !== 'side'
        ? this.overlay
        : this.suggested ? this.suggestedSlot.host : this.currentSlot.host,
    }
  }

  private referenceFor(viewport: HTMLDivElement, clientX?: number): ViewReference | undefined {
    let item: ImageItem | undefined
    if (viewport === this.currentSlot.host) item = this.current
    else if (viewport === this.suggestedSlot.host) item = this.suggested
    else if (this.peeking) item = this.current
    else if (this.mode === 'wipe' && clientX !== undefined) {
      const rect = viewport.getBoundingClientRect()
      item = clientX - rect.left < rect.width * this.wipe / 100 ? this.current : this.suggested
    } else item = this.suggested ?? this.current
    return item ? {item, viewport} : undefined
  }

  private referenceFromEvent(event: MouseEvent): ViewReference | undefined {
    const target = event.target as Element
    if (target.closest('button, .pc-wipe')) return
    const viewport = target.closest<HTMLDivElement>('.pc-viewport')
    if (!viewport || !this.shell.contains(viewport)) return
    return this.referenceFor(viewport, event.clientX)
  }

  private onWheel(event: WheelEvent): void {
    const reference = this.referenceFromEvent(event)
    if (!reference?.item.element) return
    event.preventDefault()
    this.endGestures()
    const size = this.viewportSize(reference.viewport)
    if (!size.width || !size.height) return
    const rect = reference.viewport.getBoundingClientRect()
    const cursor = {x: event.clientX - rect.left, y: event.clientY - rect.top}
    const before = this.transform(reference)
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1)
    const factor = Math.exp(-clamp(delta, -500, 500) * 0.0018)
    if (this.zoomKind === 'fit') {
      const fitScale = fitComparisonScale(reference.item, size)
      this.zoomValue = clamp(this.zoomValue * factor, 0.1, Math.max(1, 64 / fitScale))
    } else {
      this.zoomValue = clamp(this.zoomValue * factor, 0.001, 64)
    }
    this.center = getComparisonZoomCenter(before, size, cursor, this.scale(reference.item, reference.viewport))
    this.center = this.transform(reference).center
    this.render()
  }

  private onPanStart(event: PointerEvent): void {
    if (event.button !== 0 || this.pan || this.wipePointer !== undefined) return
    const reference = this.referenceFromEvent(event)
    if (!reference?.item.element) return
    event.preventDefault()
    reference.viewport.focus({preventScroll: true})
    const transform = this.transform(reference)
    this.pan = {
      pointerId: event.pointerId,
      viewport: reference.viewport,
      item: reference.item,
      origin: {x: event.clientX, y: event.clientY},
      center: transform.center,
      width: transform.width,
      height: transform.height,
    }
    reference.viewport.setPointerCapture(event.pointerId)
    this.shell.classList.add('pc-panning')
  }

  private onPanMove(event: PointerEvent): void {
    const gesture = this.pan
    if (!gesture || event.pointerId !== gesture.pointerId) return
    this.center = {
      x: gesture.center.x - (event.clientX - gesture.origin.x) / gesture.width,
      y: gesture.center.y - (event.clientY - gesture.origin.y) / gesture.height,
    }
    this.center = this.transform(gesture).center
    this.scheduleRender()
  }

  private onKeyDown(event: KeyboardEvent): void {
    const target = event.target as Element
    if (target.closest('button, .pc-wipe, input, select, textarea')) return
    const viewport = target.closest<HTMLDivElement>('.pc-viewport')
    if (!viewport) return
    const reference = this.referenceFor(viewport)
    if (!reference?.item.element) return
    if (event.key === '0' || event.key === 'Home') {
      event.preventDefault()
      event.stopPropagation()
      this.reset()
    } else if (event.key === '1') {
      event.preventDefault()
      event.stopPropagation()
      this.setZoom('actual')
    } else if (event.key === '+' || event.key === '=' || event.key === '-') {
      event.preventDefault()
      event.stopPropagation()
      this.setZoom(this.scale(reference.item, viewport) * (event.key === '-' ? 0.8 : 1.25))
    } else if (event.key.startsWith('Arrow')) {
      event.preventDefault()
      event.stopPropagation()
      const transform = this.transform(reference)
      const amount = event.shiftKey ? 160 : 40
      this.center = {
        x: transform.center.x + (event.key === 'ArrowLeft' ? -amount : event.key === 'ArrowRight' ? amount : 0) / transform.width,
        y: transform.center.y + (event.key === 'ArrowUp' ? -amount : event.key === 'ArrowDown' ? amount : 0) / transform.height,
      }
      this.center = this.transform(reference).center
      this.render()
    } else if (event.key === 'Escape') {
      event.stopPropagation()
      this.endGestures()
      this.peekCurrent(false)
    }
  }

  private wipeAt(clientX: number): void {
    const rect = this.overlay.getBoundingClientRect()
    if (rect.width) this.setWipe((clientX - rect.left) / rect.width * 100)
  }

  private scheduleRender(): void {
    if (this.destroyed || this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.render()
    })
  }

  private updateSlot(slot: ImageSlot, item: ImageItem | undefined, viewport: HTMLDivElement, fallback: string): void {
    slot.label.hidden = !item
    const title = slot.label.firstElementChild as HTMLSpanElement
    title.textContent = item?.source.label || fallback
    slot.meta.textContent = item
      ? this.formatNumber(item.width) + ' × ' + this.formatNumber(item.height) + ' · ' + this.formatScale(this.scale(item, viewport))
      : ''
    slot.status.hidden = Boolean(item?.element)
    slot.status.dataset.error = String(Boolean(item?.error))
    const status = slot.status.firstElementChild as HTMLDivElement
    status.textContent = item?.error ?? (item?.loading ? 'Loading ' + fallback.toLowerCase() + '…' : 'Choose an image to compare.')
    if (!item?.element) return
    if (item.element.parentElement !== slot.plane) slot.plane.append(item.element)
    const transform = getComparisonTransform(item, this.viewportSize(viewport), this.scale(item, viewport), this.center)
    item.element.style.transform = 'translate3d(' + transform.x + 'px,' + transform.y + 'px,0) scale(' + transform.scale + ')'
  }

  private formatNumber(value: number, digits = 0): string {
    return value.toLocaleString('en-US', {useGrouping: Math.abs(value) >= 10_000, maximumFractionDigits: digits}).replaceAll(',', '\u202f')
  }

  private formatScale(scale: number): string {
    return this.formatNumber(scale * 100, scale < 0.1 ? 2 : 1) + '%'
  }

  private render(): void {
    if (this.destroyed) return
    if (this.frame) {
      cancelAnimationFrame(this.frame)
      this.frame = 0
    }
    const overlayMode = Boolean(this.suggested) && this.mode !== 'side'
    this.side.hidden = overlayMode
    this.overlay.hidden = !overlayMode
    this.side.dataset.single = String(!this.suggested)
    this.suggestedSlot.host.hidden = !this.suggested
    this.emptyBadge.hidden = !this.current || Boolean(this.suggested)
    this.wipeHandle.hidden = !overlayMode || this.mode !== 'wipe'
    this.peekButton.hidden = !overlayMode || this.mode !== 'toggle'
    if (overlayMode) {
      this.overlayCurrent.host.hidden = this.mode === 'toggle' && !this.peeking
      this.overlaySuggested.host.hidden = this.mode === 'toggle' && this.peeking
      this.overlaySuggested.host.style.clipPath = this.mode === 'wipe' ? 'inset(0 0 0 ' + this.wipe + '%)' : ''
      this.updateSlot(this.overlayCurrent, this.current, this.overlay, 'Current')
      this.updateSlot(this.overlaySuggested, this.suggested, this.overlay, 'Suggested')
    } else {
      this.updateSlot(this.currentSlot, this.current, this.currentSlot.host, 'Current')
      this.updateSlot(this.suggestedSlot, this.suggested, this.suggestedSlot.host, 'Suggested')
    }
    this.wipeHandle.style.left = this.wipe + '%'
    this.wipeHandle.dataset.edge = this.wipe <= 2 ? 'start' : this.wipe >= 98 ? 'end' : ''
    this.wipeHandle.setAttribute('aria-valuenow', String(Math.round(this.wipe)))
    this.wipeHandle.setAttribute('aria-valuetext', Math.round(this.wipe) + '% current, ' + Math.round(100 - this.wipe) + '% suggested')
    this.peekButton.textContent = this.peeking ? 'Showing current' : 'Hold for current'
    this.peekButton.setAttribute('aria-pressed', String(this.peeking))
    const loading = Boolean(this.current?.loading || this.suggested?.loading)
    this.shell.setAttribute('aria-busy', String(loading))
    const errors = [this.current?.error ? 'Current: ' + this.current.error : '', this.suggested?.error ? 'Suggested: ' + this.suggested.error : ''].filter(Boolean)
    const reference = this.defaultReference()
    const state: ComparisonState = {
      mode: this.mode,
      zoom: reference ? this.scale(reference.item, reference.viewport) : 1,
      fit: this.zoomKind === 'fit' && Math.abs(this.zoomValue - 1) < 0.00001,
      loading,
      ...(errors.length ? {error: errors.join(' ')} : {}),
    }
    if (!this.lastState || state.mode !== this.lastState.mode || state.zoom !== this.lastState.zoom || state.fit !== this.lastState.fit || state.loading !== this.lastState.loading || state.error !== this.lastState.error) {
      this.lastState = state
      this.onStateChange?.({...state})
    }
  }
}

export default ComparisonStage
