export type Sample = {
  filename: string
  key: string
  url: string
}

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
    return `local/${stem}`
  }
  const longest = Math.max(...candidates.map(({name}) => name.length))
  const keys = candidates.filter(({name}) => name.length === longest).map(({key}) => key)
  if (keys.length === 1) {
    return keys[0]
  }
  // input and corpus can contain different originals with the same stem. Don’t save to the wrong one.
  return current && keys.includes(current) ? current : ''
}
