import type {CropPreset} from './geometry.ts'

import {fromPercentRatio} from './aspects.ts'
import {defaultPreset} from './geometry.ts'

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const allowed = new Set(['ratio', 'size', 'position', 'x', 'y'])

export type RatioUnits = 'aspect' | 'percent'

export function parsePreset(value: unknown, units: RatioUnits = 'aspect'): CropPreset {
  if (!isRecord(value)) {
    throw new Error('Expected normal-crop options.')
  }
  for (const [key, number] of Object.entries(value)) {
    if (!allowed.has(key)) {
      throw new Error(`Unknown crop option: ${key}.`)
    }
    if (typeof number !== 'number' || !Number.isFinite(number) || (key === 'ratio' ? number <= 0 : number < 0 || number > 100)) {
      throw new Error(`Invalid ${key}: ${JSON.stringify(number)}.`)
    }
  }
  const {size, x, y, position, ratio} = value as Partial<CropPreset> & {position?: number}
  const defaults = defaultPreset()
  return {
    ...ratio === undefined ? {} : {ratio: units === 'percent' ? fromPercentRatio(ratio) : ratio},
    size: size ?? defaults.size,
    x: x ?? position ?? defaults.x,
    y: y ?? position ?? defaults.y,
  }
}

export type CropLibrary = Record<string, Record<string, CropPreset>>

/** Entry key → preset name → normal-crop options (never pixel coordinates). */
export class PresetBook {
  static parse(text: string, units: RatioUnits = 'aspect') {
    return PresetBook.fromData(JSON.parse(text), units)
  }

  static fromData(data: unknown, units: RatioUnits = 'aspect') {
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
        book.set(entry, name, parsePreset(preset, units))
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
