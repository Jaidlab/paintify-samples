export type Dimensions = {
  height: number
  width: number
}
/** A pixel rectangle. It may extend past the image, whose edge pixels then fill the excess. */
export type Box = Dimensions & {
  x: number
  y: number
}
export type CropPreset = {
  /** Width divided by height; omit to keep the reference image’s aspect. */
  ratio?: number
  /** The crop’s short side as a percentage of the image’s short edge. */
  radius: number
  /** The crop’s horizontal center as a percentage of the image width. */
  x: number
  /** The crop’s vertical center as a percentage of the image height. */
  y: number
}

/** Four times the short edge leaves plenty of room for edge padding without unbounded allocations. */
export const maxRadius = 400

export const defaultPreset = (): CropPreset => ({
  radius: 100,
  x: 50,
  y: 50,
})

// Math.round(-0.4) is -0, which would leak into JSON and strict equality checks.
const round = (value: number) => Math.round(value) + 0

/** Unrounded crop dimensions at radius 100: the short side spans the image’s short edge. */
function unitDimensions(source: Dimensions, ratio: number | undefined): Dimensions {
  if (ratio === undefined) return source
  const short = Math.min(source.width, source.height)
  return ratio >= 1 ? {width: short * ratio, height: short} : {width: short, height: short / ratio}
}

/** Scale and position never depend on where the crop would touch the image bounds. */
export function rectangle(source: Dimensions, preset: CropPreset): Box {
  const unit = unitDimensions(source, preset.ratio)
  const width = round(unit.width * preset.radius / 100)
  const height = round(unit.height * preset.radius / 100)
  if (!width || !height) return {width: 0, height: 0, x: 0, y: 0}
  return {
    width,
    height,
    x: round(source.width * preset.x / 100 - width / 2),
    y: round(source.height * preset.y / 100 - height / 2),
  }
}

/**
 * Why a crop can’t be used, if it can’t. Extreme ratios make the long side huge because the radius sizes the short side, so cap it at the same padding limit as the radius.
 */
export function cropProblem(source: Dimensions, box: Box): 'empty' | 'oversized' | undefined {
  if (!box.width || !box.height) return 'empty'
  if (Math.max(box.width, box.height) > Math.max(source.width, source.height) * maxRadius / 100) return 'oversized'
}

export const overflows = (source: Dimensions, box: Box) => box.x < 0 || box.y < 0 || box.x + box.width > source.width || box.y + box.height > source.height

/**
 * Split a nonempty box into the image region it covers (at least one pixel) and how many times the nearest edge pixels repeat on each side, like NumPy’s `pad(mode='edge')`.
 */
export function edgePadding(source: Dimensions, box: Box) {
  const axis = (start: number, length: number, size: number) => {
    const from = Math.min(Math.max(start, 0), size - 1)
    const covered = Math.min(Math.max(start + length, from + 1), size) - from
    const before = Math.min(Math.max(from - start, 0), length - covered)
    return {from, covered, before, after: length - covered - before}
  }
  const x = axis(box.x, box.width, source.width)
  const y = axis(box.y, box.height, source.height)
  return {
    region: {x: x.from, y: y.from, width: x.covered, height: y.covered},
    left: x.before,
    right: x.after,
    top: y.before,
    bottom: y.after,
  }
}

// Keep subpixel precision in normalized space, but not binary rounding noise in the preset file.
const percent = (value: number, max = 100, whole = false) => {
  const bounded = Math.min(max, Math.max(0, value))
  return whole ? Math.round(bounded) : Number(bounded.toFixed(4))
}

/** Snap normalized percentages, never the aspect ratio or the pixel rectangle. */
export function snapPreset(preset: CropPreset): CropPreset {
  const radius = percent(preset.radius, maxRadius, true)
  const x = percent(preset.x, 100, true)
  const y = percent(preset.y, 100, true)
  return radius === preset.radius && x === preset.x && y === preset.y ? preset : {...preset, radius, x, y}
}

/** Translate a desired top-left pixel into center percentages. The center stays on the image. */
export function moveTo(source: Dimensions, preset: CropPreset, left: number, top: number): CropPreset {
  const box = rectangle(source, preset)
  return {
    ...preset,
    x: percent(100 * (left + box.width / 2) / source.width),
    y: percent(100 * (top + box.height / 2) / source.height),
  }
}

/** Move relative to the starting percentages, without rounding the starting position through pixels. */
export function moveBy(source: Dimensions, preset: CropPreset, dx: number, dy: number, unit: 'pixels' | 'percent' = 'pixels'): CropPreset {
  const shift = (value: number, delta: number, size: number) => delta ? percent(value + (unit === 'percent' ? delta : 100 * delta / size)) : value
  return {...preset, x: shift(preset.x, dx, source.width), y: shift(preset.y, dy, source.height)}
}

/** Drag the lower-right corner along the chosen aspect ratio around a fixed center. */
export function resizeBy(source: Dimensions, preset: CropPreset, dx: number, dy: number, snap = false): CropPreset {
  const unit = unitDimensions(source, preset.ratio)
  // The corner sits half a crop away from the center, so it follows the pointer when the full size changes twice as much.
  const delta = 2 * (dx * unit.width + dy * unit.height) / (unit.width ** 2 + unit.height ** 2)
  const radius = percent(preset.radius + 100 * delta, maxRadius, snap)
  return snap ? snapPreset({...preset, radius}) : {...preset, radius}
}
