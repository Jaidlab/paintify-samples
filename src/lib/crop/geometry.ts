import normalCrop from './vendor/normal-crop/main.ts'

export type Dimensions = {
  height: number
  width: number
}
export type CropPreset = {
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
const percent = (value: number) => Number(Math.min(100, Math.max(0, value)).toFixed(4))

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

/** Drag the lower-right corner along the chosen aspect ratio, keeping the other corner anchored. */
export function resizeBy(source: Dimensions, preset: CropPreset, dx: number, dy: number): CropPreset {
  const box = rectangle(source, preset)
  const aspect = preset.ratio === undefined ? source.width / source.height : preset.ratio / 100
  const w = Math.min(source.width, source.height * aspect)
  const h = Math.min(source.height, source.width / aspect)
  const delta = (dx * w + dy * h) / (w * w + h * h)
  const scale = Math.min(preset.size / 100 + delta, (source.width - box.x) / w, (source.height - box.y) / h)
  return moveTo(source, {
    ...preset,
    size: percent(scale * 100),
  }, box.x, box.y)
}
