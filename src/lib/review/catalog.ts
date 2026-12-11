export type ReviewShot = {
  /** SHA-256 of the saved JXL, not the request fingerprint (repeats have the same fingerprint). */
  hash: string
  source: string
  original?: string
  fallback?: true
}

export type ReviewRow = {id: string; title: string; thumbnail?: string; cells: Record<string, ReviewShot[]>}
export type ModelMatrix = {styles: string[]; rows: ReviewRow[]}
/** `outDir` is the absolute, front-slashed `out/` folder on the build machine; shot sources are relative to it. */
export type ReviewCatalog = {outDir: string; models: (ModelMatrix & {id: string})[]}

/** Deduplicate media by hash, but review each take independently, even if a provider repeats identical bytes. */
export const shotKey = (shot: ReviewShot) => JSON.stringify([shot.source, shot.hash])

export const shotUrl = (shot: ReviewShot) => `shots/${shot.hash}.jxl`
export const thumbUrl = (shot: ReviewShot) => `thumbs/${shot.hash}.jxl`
export const originalUrl = (shot: ReviewShot) => `originals/${shot.original}`
export const inputThumbUrl = (original: string) => `thumbs/input-${original}`
export const referenceThumbUrl = (shot: ReviewShot) => inputThumbUrl(shot.original!)
