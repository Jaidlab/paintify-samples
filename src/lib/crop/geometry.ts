import normalCrop from './vendor/normal-crop/main.ts'

export type Dimensions = {
  height: number
  width: number
}
export type CropPreset = {
  /** Width divided by height; omit to keep the reference image’s aspect. */
  ratio?: number
  size: number
  x: number
  y: number
}

export const defaultPreset = (): CropPreset => ({
  size: 100,
  x: 50,
  y: 50,
})
export const rectangle = (source: Dimensions, preset: CropPreset) => normalCrop({
  ...source,
  ...preset,
})

// Keep subpixel precision in normalized space, but not binary rounding noise in the preset file.
const percent = (value: number, whole = false) => {
  const bounded = Math.min(100, Math.max(0, value))
  return whole ? Math.round(bounded) : Number(bounded.toFixed(4))
}

/** Snap normalized percentages, never the aspect ratio or the pixel rectangle. */
export function snapPreset(preset: CropPreset): CropPreset {
  const size = percent(preset.size, true)
  const x = percent(preset.x, true)
  const y = percent(preset.y, true)
  return size === preset.size && x === preset.x && y === preset.y ? preset : {...preset, size, x, y}
}

/** Translate a desired top-left pixel into percentages of *available travel*, not of the image. */
export function moveTo(source: Dimensions, preset: CropPreset, left: number, top: number): CropPreset {
  const box = rectangle(source, preset)
  const travelX = source.width - box.width
  const travelY = source.height - box.height
  return {
    ...preset,
    x: travelX ? percent(100 * left / travelX) : preset.x,
    y: travelY ? percent(100 * top / travelY) : preset.y,
  }
}

/** Move relative to the starting percentages, without rounding the starting position through pixels. */
export function moveBy(source: Dimensions, preset: CropPreset, dx: number, dy: number, unit: 'pixels' | 'percent' = 'pixels'): CropPreset {
  const box = rectangle(source, preset)
  const shift = (value: number, delta: number, travel: number) => {
    if (!delta || !travel) return value
    return percent(value + (unit === 'percent' ? delta : 100 * delta / travel))
  }
  return {...preset, x: shift(preset.x, dx, source.width - box.width), y: shift(preset.y, dy, source.height - box.height)}
}

/** Drag the lower-right corner along the chosen aspect ratio, keeping the other corner anchored. */
export function resizeBy(source: Dimensions, preset: CropPreset, dx: number, dy: number, snap = false): CropPreset {
  const box = rectangle(source, preset)
  const aspect = preset.ratio ?? source.width / source.height
  const w = Math.min(source.width, source.height * aspect)
  const h = Math.min(source.height, source.width / aspect)
  const delta = (dx * w + dy * h) / (w * w + h * h)
  const scale = Math.min(preset.size / 100 + delta, w ? (source.width - box.x) / w : Infinity, h ? (source.height - box.y) / h : Infinity)
  // Position depends on the *final* size: snapping it after solving for the anchor would shift the frame.
  const size = percent(scale * 100, snap)
  if (snap && size === preset.size) return snapPreset(preset)
  const resized = moveTo(source, {...preset, size}, box.x, box.y)
  return snap ? snapPreset(resized) : resized
}
