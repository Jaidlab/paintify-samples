import type {CropPreset} from '../src/lib/crop/geometry.ts'

import {parsePreset, PresetBook} from '../src/lib/crop/presets.ts'

const prefix = 'paintify-crop/v2/preset/'
const percentPrefix = 'paintify-crop/preset/'

function parsePair(text: string) {
  const pair: unknown = JSON.parse(text)
  if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(part => typeof part === 'string' && part.trim())) throw new Error('Invalid stored preset key.')
  return pair as [string, string]
}

/** Different tabs can edit different entries without writing stale copies of the entire library. */
export class LocalPresets extends PresetBook {
  private readonly pending = new Map<string, CropPreset | null>
  private timer?: number

  constructor(private readonly reportWrite: (ok: boolean) => void) { super() }

  restore() {
    const obsolete: string[] = []
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index)
      if (key?.startsWith(prefix)) this.receive(key, localStorage.getItem(key))
      else if (key?.startsWith(percentPrefix)) obsolete.push(key)
    }
    // Load new records first, so an interrupted migration never replaces a newer edit or converts it twice.
    for (const key of obsolete) {
      const [entry, name] = parsePair(key.slice(percentPrefix.length))
      const text = localStorage.getItem(key)
      if (text !== null && !this.get(entry, name)) this.set(entry, name, parsePreset(JSON.parse(text), 'percent'))
    }
    // Keep presets made with the initial single-record deployment, if any.
    const oldKey = 'paintify-crop.presets.v1'
    const old = localStorage.getItem(oldKey)
    if (old) {
      const imported = PresetBook.parse(old, 'percent')
      for (const entry of imported.keys()) {
        for (const name of imported.names(entry)) {
          if (!this.get(entry, name)) this.set(entry, name, imported.get(entry, name)!)
        }
      }
      obsolete.push(oldKey)
    }
    if (obsolete.length && this.flush()) {
      for (const key of obsolete) localStorage.removeItem(key)
    }
  }

  receive(key: string, text: string | null) {
    if (!key.startsWith(prefix) || this.pending.has(key)) return false
    const [entry, name] = parsePair(key.slice(prefix.length))
    if (text === null) super.remove(entry, name)
    else super.set(entry, name, parsePreset(JSON.parse(text)))
    return true
  }

  override set(entry: string, name: string, preset: CropPreset) {
    super.set(entry, name, preset)
    this.queue(entry, name, preset)
  }

  override remove(entry: string, name: string) {
    super.remove(entry, name)
    this.queue(entry, name, null)
  }

  flush() {
    clearTimeout(this.timer)
    if (!this.pending.size) return true
    try {
      for (const [key, preset] of this.pending) {
        if (preset) localStorage.setItem(key, JSON.stringify(preset))
        else localStorage.removeItem(key)
      }
      this.pending.clear()
      this.reportWrite(true)
      return true
    } catch {
      this.reportWrite(false)
      return false
    }
  }

  private queue(entry: string, name: string, preset: CropPreset | null) {
    this.pending.set(prefix + JSON.stringify([entry, name]), preset)
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.flush(), 120)
  }
}
