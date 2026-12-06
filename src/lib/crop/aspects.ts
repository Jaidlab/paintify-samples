import type {Dimensions} from './geometry.ts'

export const aspectRatios = [[1, 1], [3, 2], [4, 3], [5, 4], [16, 9], [21, 9], [2, 3], [3, 4], [4, 5], [9, 16]].map(([width, height]) => ({
  label: `${width}:${height}`,
  width,
  height,
  ratio: width / height,
  reverse: height / width,
}))

/** The source ratios that need no explicit corpus crop. Compare integer pixel dimensions exactly. */
export function hasPreferredRatio({width, height}: Dimensions) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) return false
  const long = Math.max(width, height)
  const short = Math.min(width, height)
  return long === short || long * 3 === short * 4 || long * 9 === short * 16
}

/** Emit the exact width/height ratio, using a plain 1 for square. */
export function formatRatio(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio <= 0) throw new RangeError('Expected a positive finite crop ratio.')
  if (ratio === 1) return '1'
  for (const aspect of aspectRatios) {
    if (ratio === aspect.ratio) return `${aspect.width} / ${aspect.height}`
    if (ratio === aspect.reverse) return `${aspect.height} / ${aspect.width}`
  }

  // Recover compact aspects for custom values and reversed source dimensions using continued fractions.
  let w0 = 0, w1 = 1, h0 = 1, h1 = 0
  let rest = ratio
  while (Number.isFinite(rest)) {
    const whole = Math.floor(rest)
    const w = whole * w1 + w0
    const h = whole * h1 + h0
    if (w / h === ratio) return `${w} / ${h}`
    if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h)) break
    w0 = w1
    w1 = w
    h0 = h1
    h1 = h
    rest = 1 / (rest - whole)
  }
  // For extreme custom values, use a power-of-two denominator to preserve the exact float.
  const places = ratio.toString(2).split('.')[1]?.length ?? 0
  const denominator = 2 ** Math.min(places, 1023)
  return `${ratio * denominator} / ${denominator}`
}

export function reverseRatio(ratio: number | undefined, source?: Dimensions) {
  if (ratio === undefined) return source && source.height / source.width
  // Use the exact menu values in both directions.
  for (const aspect of aspectRatios) {
    if (ratio === aspect.ratio) return aspect.reverse
    if (ratio === aspect.reverse) return aspect.ratio
  }
  const inverse = 1 / ratio
  return Number.isFinite(inverse) && inverse > 0 ? inverse : undefined
}

/** Only for data known to use the former percentage convention. Keep named ratios on their exact menu values. */
export function fromPercentRatio(percent: number) {
  for (const aspect of aspectRatios) {
    if (aspect.ratio * 100 === percent) return aspect.ratio
    if (aspect.reverse * 100 === percent) return aspect.reverse
  }
  return Math.max(Number.MIN_VALUE, percent / 100)
}
