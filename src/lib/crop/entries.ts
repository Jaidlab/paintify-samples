import type {CropPreset} from './geometry.ts'

export type Sample = {
  filename: string
  key: string
  title?: string
  crop?: CropPreset
  cropValid?: boolean
  url: string
}

export const sampleLabel = (sample: Sample) => sample.title?.trim() || sample.key.slice(sample.key.indexOf('/') + 1)

export const sampleOptionLabel = (sample: Sample) => (sample.cropValid ? sample.crop ? '✓ ' : '◇ ' : '') + sampleLabel(sample)

export const supportedFilename = /\.(?:jpe?g|jxl|png|webp)$/i

/** A render is named <entry>.<model>.<style>[.<attributes>].jxl. Entry names can themselves contain dots. */
export function entryForFile(filename: string, samples: ReadonlyArray<Sample>, current?: string) {
  const stem = filename.replace(supportedFilename, '')
  const lower = stem.toLowerCase()
  const candidates = samples.map(({key}) => ({
    key,
    name: key.slice(key.indexOf('/') + 1).toLowerCase(),
  }))
    .filter(({name}) => lower === name || lower.startsWith(`${name}.`))
  if (!candidates.length) {
    return ''
  }
  const longest = Math.max(...candidates.map(({name}) => name.length))
  const keys = candidates.filter(({name}) => name.length === longest).map(({key}) => key)
  if (keys.length === 1) {
    return keys[0]
  }
  // Case-insensitive matches can be ambiguous. Don’t save to the wrong entry.
  return current && keys.includes(current) ? current : ''
}
