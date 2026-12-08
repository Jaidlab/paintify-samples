export type ReviewChoice = 'keep' | 'candidate' | 'revisit'

export type Review = {
  choice?: ReviewChoice
  candidateId?: string
  note: string
  updatedAt: string
}

export type ReviewLibrary = {
  version: 1
  auditDate?: string
  reviews: Record<string, Review>
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>
type KnownEntry = {id: string, candidates: Array<{id: string}>}

const storageKey = 'paintify-source-review:v1'

/** Review choices stay separate from the corpus and can travel as a JSON export. */
export class ReviewStore {
  readonly reviews = new Map<string, Review>()
  persistent = true
  private storage?: StorageLike

  constructor(storage?: StorageLike, private readonly key = storageKey) {
    try {
      this.storage = storage ?? globalThis.localStorage
      const saved = this.storage?.getItem(this.key)
      if (saved) {
        const data = this.parse(saved)
        for (const [id, review] of Object.entries(data.reviews)) this.reviews.set(id, review)
      }
      if (!this.storage) this.persistent = false
    } catch {
      this.persistent = false
    }
  }

  get(id: string): Review | undefined {
    return this.reviews.get(id)
  }

  set(id: string, patch: Partial<Pick<Review, 'choice' | 'candidateId' | 'note'>>) {
    const review = {...this.reviews.get(id), note: '', ...patch, updatedAt: new Date().toISOString()} as Review
    if (patch.note === undefined) review.note = this.reviews.get(id)?.note ?? ''
    if (review.choice !== 'candidate') delete review.candidateId
    this.reviews.set(id, review)
    this.save()
    return review
  }

  clear(id: string) {
    this.reviews.delete(id)
    this.save()
  }

  snapshot(): ReviewLibrary {
    return {version: 1, reviews: Object.fromEntries([...this.reviews].map(([id, review]) => [id, {...review}]))}
  }

  /** Validate the entire import before applying anything; reject unknown candidate choices. */
  import(text: string, entries: Array<KnownEntry>, expectedAuditDate?: string) {
    const data = this.parse(text)
    if (expectedAuditDate && data.auditDate !== expectedAuditDate) {
      throw new Error('This review is from a different or unspecified audit. Import a ' + expectedAuditDate + ' review export.')
    }
    const known = new Map(entries.map(entry => [entry.id, entry]))
    const additions: Array<[string, Review]> = []
    let skipped = 0
    for (const [id, review] of Object.entries(data.reviews)) {
      const entry = known.get(id)
      if (!entry) {
        skipped++
        continue
      }
      if (review.choice === 'candidate' && !entry.candidates.some(candidate => candidate.id === review.candidateId)) {
        throw new Error('The saved candidate for ' + id + ' is not in this catalog.')
      }
      additions.push([id, review])
    }
    for (const [id, review] of additions) this.reviews.set(id, review)
    this.save()
    return {imported: additions.length, skipped}
  }

  private parse(text: string): ReviewLibrary {
    if (text.length > 5_000_000) throw new Error('The review file is too large.')
    const data: unknown = JSON.parse(text)
    if (!data || typeof data !== 'object' || !('version' in data) || data.version !== 1 || !('reviews' in data) || !data.reviews || typeof data.reviews !== 'object' || Array.isArray(data.reviews)) {
      throw new Error('Choose a version 1 Paintify review export.')
    }
    const reviews: Record<string, Review> = Object.create(null)
    for (const [id, value] of Object.entries(data.reviews)) {
      if (!/^[a-z0-9_][a-z0-9_-]*$/i.test(id) || id === '__proto__' || id === 'constructor' || !value || typeof value !== 'object') throw new Error('The review file contains an invalid entry.')
      const review = value as Review
      if (review.choice !== undefined && !['keep', 'candidate', 'revisit'].includes(review.choice)) throw new Error('Unknown review choice for ' + id + '.')
      if (typeof review.note !== 'string' || review.note.length > 10_000 || typeof review.updatedAt !== 'string' || !Number.isFinite(Date.parse(review.updatedAt))) throw new Error('Invalid review details for ' + id + '.')
      if (review.choice === 'candidate' && (typeof review.candidateId !== 'string' || !review.candidateId)) throw new Error('Missing selected candidate for ' + id + '.')
      reviews[id] = {
        ...(review.choice ? {choice: review.choice} : {}),
        ...(review.choice === 'candidate' ? {candidateId: review.candidateId} : {}),
        note: review.note,
        updatedAt: review.updatedAt,
      }
    }
    return {version: 1, ...('auditDate' in data && typeof data.auditDate === 'string' ? {auditDate: data.auditDate} : {}), reviews}
  }

  private save() {
    try {
      if (!this.storage) {
        this.persistent = false
        return
      }
      this.storage.setItem(this.key, JSON.stringify(this.snapshot()))
      this.persistent = true
    } catch {
      this.persistent = false
    }
  }
}
