import type {CropPreset, Dimensions} from './geometry.ts'
import type {CropLibrary} from './presets.ts'

import {formatRatio} from './aspects.ts'
import {defaultPreset} from './geometry.ts'

export const libraryHeader = '// paintify-crops: ratio = width / height'
const defaults = defaultPreset()

/** Omit a redundant override in the output, not in the stored preset: another reference can have a different aspect. */
export function omitSourceRatio(preset: CropPreset, source?: Dimensions): CropPreset {
  if (!source || preset.ratio !== source.width / source.height) return preset
  const {ratio: _ratio, ...options} = preset
  return options
}

/** A pasteable JS object literal, shared by the inspector, clipboard and ES module writer. */
export function formatPreset(preset: CropPreset) {
  const fields: string[] = []
  if (preset.ratio !== undefined) fields.push(`ratio: ${formatRatio(preset.ratio)}`)
  for (const key of ['size', 'x', 'y'] as const) {
    if (preset[key] !== defaults[key]) fields.push(`${key}: ${preset[key]}`)
  }
  return `{${fields.join(', ')}}`
}

function propertyName(name: string) {
  if (name === '__proto__') return '["__proto__"]' // A plain property here would set the object's prototype.
  return /^[a-z_$][\w$]*$/i.test(name) ? name : JSON.stringify(name)
}

export function formatLibrary(library: CropLibrary) {
  const lines = [libraryHeader, 'export default {']
  for (const [entry, presets] of Object.entries(library)) {
    lines.push(`  ${propertyName(entry)}: {`)
    for (const [name, preset] of Object.entries(presets)) {
      lines.push(`    ${propertyName(name)}: ${formatPreset(preset)},`)
    }
    lines.push('  },')
  }
  return [...lines, '}', ''].join('\n')
}
