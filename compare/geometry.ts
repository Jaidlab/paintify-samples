export interface ComparisonSize {
  width: number
  height: number
}

export interface ComparisonPoint {
  x: number
  y: number
}

export interface ComparisonTransform extends ComparisonSize {
  x: number
  y: number
  scale: number
  center: ComparisonPoint
}

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
export const positive = (value: number, fallback = 1) => Number.isFinite(value) && value > 0 ? value : fallback

/** Uniform contain scale. The two axes are never stretched independently. */
export function fitComparisonScale(image: ComparisonSize, viewport: ComparisonSize): number {
  return Math.min(positive(viewport.width) / positive(image.width), positive(viewport.height) / positive(image.height))
}

/** Keep an undersized axis centered, and prevent panning past a large image's edges. */
export function getComparisonTransform(
  image: ComparisonSize,
  viewport: ComparisonSize,
  scale: number,
  center: ComparisonPoint = {x: 0.5, y: 0.5},
): ComparisonTransform {
  const width = positive(image.width) * positive(scale)
  const height = positive(image.height) * positive(scale)
  const viewWidth = Math.max(0, viewport.width)
  const viewHeight = Math.max(0, viewport.height)
  const bound = (value: number, extent: number, available: number) => {
    if (extent <= available) return 0.5
    const margin = available / (2 * extent)
    return clamp(Number.isFinite(value) ? value : 0.5, margin, 1 - margin)
  }
  const boundedCenter = {
    x: bound(center.x, width, viewWidth),
    y: bound(center.y, height, viewHeight),
  }
  return {
    x: viewWidth / 2 - boundedCenter.x * width,
    y: viewHeight / 2 - boundedCenter.y * height,
    width,
    height,
    scale: positive(scale),
    center: boundedCenter,
  }
}

/** Move the normalized camera so the source point beneath the cursor stays fixed. */
export function getComparisonZoomCenter(
  before: ComparisonTransform,
  viewport: ComparisonSize,
  cursor: ComparisonPoint,
  nextScale: number,
): ComparisonPoint {
  const anchor = {
    x: (cursor.x - before.x) / before.width,
    y: (cursor.y - before.y) / before.height,
  }
  const ratio = positive(nextScale) / before.scale
  return {
    x: anchor.x - (cursor.x - viewport.width / 2) / (before.width * ratio),
    y: anchor.y - (cursor.y - viewport.height / 2) / (before.height * ratio),
  }
}
