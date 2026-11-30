import type {Dimensions} from './geometry.ts'

export const aspectRatios = [[1, 1], [3, 2], [4, 3], [5, 4], [16, 9], [21, 9], [2, 3], [3, 4], [4, 5], [9, 16]].map(([width, height]) => ({
  label: `${width}:${height}`,
  ratio: width / height * 100,
  reverse: height / width * 100,
}))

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
