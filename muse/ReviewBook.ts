import type {MuseShot} from '../src/lib/muse/catalog.ts'

const storageKey = 'paintify.muse-review.v1'

/** Use output hashes so adding or reordering runs cannot move a bookmark to a different shot. */
export class ReviewBook {
  seen = new Set<string>()
  last = new Map<string, string>()
  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
      this.seen = new Set(saved.seen)
      this.last = new Map(saved.last)
    } catch { /* Storage is optional. */ }
  }
  position(key: string, shots: MuseShot[]) {
    return Math.max(0, shots.findIndex(shot => shot.hash === this.last.get(key)))
  }
  record(key: string, shot: MuseShot) {
    this.seen.add(shot.hash)
    this.last.set(key, shot.hash)
    try {
      localStorage.setItem(storageKey, JSON.stringify({seen: [...this.seen], last: [...this.last]}))
    } catch { /* Keep tracking in memory if persistence is unavailable. */ }
  }
}
