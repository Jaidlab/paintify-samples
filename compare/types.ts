export type VerdictStatus = 'recommended' | 'review' | 'master' | 'no_upgrade' | 'not_audited'

export type ImageAsset = {
  /** Full JXL display asset. Source JXLs are reused without transcoding. */
  url: string
  /** A small JXL for navigation only. */
  thumbnail: string
  width: number
  height: number
  /** Byte count and detected format of the audited source, not its JXL rendition. */
  bytes: number
  format: string
  downloadUrl: string
  sourceUrl?: string
  /** Exact current corpus crop, in oriented source pixels. It may extend past the edges, which the crop image fills with repeated edge pixels. */
  crop?: {
    url: string
    width: number
    height: number
    x: number
    y: number
  }
}

export type Candidate = ImageAsset & {
  id: string
  label: string
  pageUrl?: string
  match: string
  provenance: string
  notes: string
  isVector: boolean
  /** The candidate is a still extracted from a source video. */
  isVideo: boolean
}

export type ComparisonEntry = {
  id: string
  title: string
  status: VerdictStatus
  summary: string
  confidence?: string
  sources: Array<{url: string; label: string}>
  current: ImageAsset
  candidates: Array<Candidate>
  /** Only observed metadata differences; the historical audit has no pixel hashes. */
  changedSinceAudit?: Array<string>
}

export type Catalog = {
  version: 1
  auditDate: string
  /** Entries researched in the latest follow-up pass. */
  focusIds?: Array<string>
  builtAt: string
  entries: Array<ComparisonEntry>
}
