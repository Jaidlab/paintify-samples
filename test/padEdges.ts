import type {Box} from '#src/lib/crop/geometry.ts'

/** Reference for NumPy’s `pad(mode='edge')`: every output pixel copies the source pixel at the clamped coordinates. */
export function padEdges(raw: Uint8Array, image: {width: number; height: number; channels: number}, box: Box) {
  const {width, height, channels} = image
  const out = new Uint8Array(box.width * box.height * channels)
  const clamp = (value: number, size: number) => Math.min(Math.max(value, 0), size - 1)
  for (let y = 0; y < box.height; y++) {
    for (let x = 0; x < box.width; x++) {
      const from = (clamp(box.y + y, height) * width + clamp(box.x + x, width)) * channels
      out.set(raw.subarray(from, from + channels), (y * box.width + x) * channels)
    }
  }
  return Buffer.from(out)
}
