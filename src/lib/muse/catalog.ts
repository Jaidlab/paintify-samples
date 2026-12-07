export type MuseShot = {
  /** SHA-256 of the saved JXL, not the request fingerprint (repeats have the same fingerprint). */
  hash: string
  source: string
  original: string
  fallback?: true
}

export type MuseRow = {id: string; title: string; cells: Record<string, MuseShot[]>}
export type MuseCatalog = {styles: string[]; rows: MuseRow[]}

export const shotUrl = (shot: MuseShot) => `shots/${shot.hash}.jxl`
export const thumbUrl = (shot: MuseShot) => `thumbs/${shot.hash}.webp`
export const originalUrl = (shot: MuseShot) => `originals/${shot.original}`
export const referenceThumbUrl = (shot: MuseShot) => `thumbs/${shot.original}.webp`
