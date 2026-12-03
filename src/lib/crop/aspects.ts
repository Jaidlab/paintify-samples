import type {Dimensions} from './geometry.ts'

export const aspectRatios = [[1, 1], [3, 2], [4, 3], [5, 4], [16, 9], [21, 9], [2, 3], [3, 4], [4, 5], [9, 16]].map(([width, height]) => ({
  label: `${width}:${height}`,
  width,
  height,
  ratio: width / height * 100,
  reverse: height / width * 100,
}))

/** Emit an actual division expression that evaluates to the stored normal-crop percentage. */
export function formatRatio(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio <= 0) throw new RangeError('Expected a positive finite crop ratio.')
  for (const aspect of aspectRatios) {
    if (ratio === aspect.ratio) return `${aspect.width} / ${aspect.height} * 100`
    if (ratio === aspect.reverse) return `${aspect.height} / ${aspect.width} * 100`
  }

  // Recover compact aspects for custom values and reversed source dimensions using continued fractions.
  let w0 = 0, w1 = 1, h0 = 1, h1 = 0
  let rest = ratio / 100
  while (Number.isFinite(rest)) {
    const whole = Math.floor(rest)
    const w = whole * w1 + w0
    const h = whole * h1 + h0
    if (w / h * 100 === ratio) return `${w} / ${h} * 100`
    // Multiplying first can preserve the last bit of a manually entered percentage.
    if (100 * w / h === ratio) return `100 * ${w} / ${h}`
    if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h)) break
    w0 = w1
    w1 = w
    h0 = h1
    h1 = h
    rest = 1 / (rest - whole)
  }
  // Not every float is a rounded aspect times 100. In that case express the percentage itself as an exact binary fraction.
  const places = ratio.toString(2).split('.')[1]?.length ?? 0
  const denominator = 2 ** Math.min(places, 1023)
  return `${ratio * denominator} / ${denominator}`
}

export function reverseRatio(ratio: number | undefined, source?: Dimensions) {
  if (ratio === undefined) return source && source.height / source.width * 100
  // Use the exact menu values in both directions. Inverting 2:3 numerically gives 150.00000000000003, not 3:2’s 150.
  for (const aspect of aspectRatios) {
    if (ratio === aspect.ratio) return aspect.reverse
    if (ratio === aspect.reverse) return aspect.ratio
  }
  const inverse = 10_000 / ratio
  return Number.isFinite(inverse) && inverse > 0 ? inverse : undefined
}
