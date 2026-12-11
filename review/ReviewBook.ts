import type {ReviewShot} from '../src/lib/review/catalog.ts'
import {shotKey} from '../src/lib/review/catalog.ts'

/** Remembers the last opened take per stack. Bookmarks identify a take, not its changing position or its potentially shared media. */
export class ReviewBook {
  last = new Map<string, string>()
  private readonly storageKey: string
  constructor(model: string) {
    this.storageKey = 'paintify.review.book.' + model
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey) ?? '{}')
      this.last = new Map(saved.last)
    } catch { /* Storage is optional. */ }
  }
  position(key: string, shots: ReviewShot[]) {
    const saved = this.last.get(key)
    return Math.max(0, shots.findIndex(shot => shotKey(shot) === saved || shot.hash === saved))
  }
  record(key: string, shot: ReviewShot) {
    this.last.set(key, shotKey(shot))
    try {
      localStorage.setItem(this.storageKey, JSON.stringify({last: [...this.last]}))
    } catch { /* Keep the bookmark in memory if persistence is unavailable. */ }
  }
}
