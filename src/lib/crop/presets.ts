import type {CropPreset} from './geometry.ts'

import {defaultPreset, maxRadius} from './geometry.ts'

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const limits: Record<string, number> = {radius: maxRadius, x: 100, y: 100}
const formerOptions = new Set(['size', 'position'])

export function parsePreset(value: unknown): CropPreset {
  if (!isRecord(value)) {
    throw new Error('Expected crop options.')
  }
  for (const [key, number] of Object.entries(value)) {
    if (formerOptions.has(key)) {
      // Converting these needs the reference image’s dimensions, so never guess.
      throw new Error(`“${key}” belongs to the former crop rules. Frame it again with radius and center x/y.`)
    }
    if (key !== 'ratio' && !Object.hasOwn(limits, key)) {
      throw new Error(`Unknown crop option: ${key}.`)
    }
    if (typeof number !== 'number' || !Number.isFinite(number) || (key === 'ratio' ? number <= 0 : number < 0 || number > limits[key])) {
      throw new Error(`Invalid ${key}: ${JSON.stringify(number)}.`)
    }
  }
  const {radius, x, y, ratio} = value as Partial<CropPreset>
  const defaults = defaultPreset()
  return {
    ...ratio === undefined ? {} : {ratio},
    radius: radius ?? defaults.radius,
    x: x ?? defaults.x,
    y: y ?? defaults.y,
  }
}

export type CropLibrary = Record<string, Record<string, CropPreset>>

/** Entry key → preset name → crop options (never pixel coordinates). */
export class PresetBook {
  static parse(text: string) {
    return PresetBook.fromData(JSON.parse(text))
  }

  static fromData(data: unknown) {
    if (!isRecord(data)) {
      throw new Error('Expected a library object keyed by sample entry.')
    }
    const book = new PresetBook
    for (const [entry, presets] of Object.entries(data)) {
      if (!entry.trim() || !isRecord(presets)) {
        throw new Error(`Invalid preset list for “${entry}”.`)
      }
      for (const [name, preset] of Object.entries(presets)) {
        if (!name.trim()) {
          throw new Error(`Missing preset name in “${entry}”.`)
        }
        book.set(entry, name, parsePreset(preset))
      }
    }
    return book
  }

  private entries = new Map<string, Map<string, CropPreset>>

  get(entry: string, name: string) {
    return this.entries.get(entry)?.get(name)
  }
  keys() {
    return [...this.entries.keys()]
  }
  merge(other: PresetBook) {
    for (const [entry, presets] of other.entries) {
      for (const [name, preset] of presets) {
        this.set(entry, name, preset)
      }
    }
  }

  names(entry: string) {
    return [...this.entries.get(entry)?.keys() ?? []]
  }

  remove(entry: string, name: string) {
    const presets = this.entries.get(entry)
    presets?.delete(name)
    if (!presets?.size) {
      this.entries.delete(entry)
    }
  }

  set(entry: string, name: string, preset: CropPreset) {
    const presets = this.entries.get(entry) ?? new Map<string, CropPreset>
    presets.set(name, {...preset})
    this.entries.set(entry, presets)
  }

  toJSON(): CropLibrary {
    return Object.fromEntries([...this.entries].map(([entry, presets]) => [entry, Object.fromEntries(presets)]))
  }
}
