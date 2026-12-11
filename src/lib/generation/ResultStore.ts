import {mkdir, open, readdir, rename, rm} from 'node:fs/promises'
import path from 'node:path'

import {readCache} from '../corpus/cache.ts'
import {sha256} from './providers.ts'
import {readResultHeader, type ResultSlot} from './resultFile.ts'
import {resultStem} from './schema.ts'

/** Takes live at `<root>/<corpus>/<style>/<model>/<seed>/`, one per seed folder. */
export class ResultStore {
  /** where this run moves the pairs it replaces, mirroring their paths below the results root */
  readonly archive: string
  /** how many seed folders this run cleared for a new take */
  superseded = 0

  constructor(private readonly root: string, run: string) {
    this.archive = path.join(`${root}_superseded`, run)
  }

  private async complete(stem: string, slot: ResultSlot) {
    const h = await readResultHeader(stem + '.msgpack')
    if (!h?.outputSha256 || h.corpusId !== slot.corpusId || h.styleId !== slot.styleId || h.modelId !== slot.modelId) return false
    if (h.seed !== slot.seed || h.fingerprint !== slot.fingerprint) return false
    const bytes = await readCache(stem + '.jxl')
    return Boolean(bytes?.length && sha256(bytes) === h.outputSha256)
  }

  /** Keep an outdated, failed or damaged take reviewable in the archive instead of overwriting it. */
  private async supersede(dir: string, lock: string) {
    const names = (await readdir(dir)).filter(name => path.join(dir, name) !== lock)
    if (!names.length) return
    const destination = path.join(this.archive, path.relative(this.root, dir))
    await mkdir(destination, {recursive: true})
    for (const name of names) await rename(path.join(dir, name), path.join(destination, name))
    this.superseded++
  }

  async withSlot<T>(slot: ResultSlot, write: (stem: string) => Promise<T>): Promise<T | 'existing'> {
    const parts = resultStem(slot)
    const stem = path.join(this.root, ...parts)
    const dir = path.dirname(stem)
    await mkdir(dir, {recursive: true})
    // Exclude other writers of the same take across processes.
    const lock = path.join(dir, '.lock')
    const handle = await open(lock, 'wx')
    try {
      if (await this.complete(stem, slot)) return 'existing'
      await this.supersede(dir, lock)
      return await write(stem)
    } finally {
      await handle.close()
      await rm(lock)
    }
  }
}
