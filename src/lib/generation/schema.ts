export const artifactSchema = 'paintify.shot.v1'
export const shotFilename = /^shot-\d+\.[\w-]+\.(?:style|orb|prompt)_[\w-]+\.[0-9a-f]{16}\.jxl$/

export const resultSchema = 'paintify.result.v2'
export const styleIdFor = ({kind, id}: {kind: 'style' | 'orb' | 'prompt'; id: string}) => kind === 'style' ? id : `${kind}_${id}`

/** the largest seed `make-seed` rolls in Slop Gallery, whose seeds take the same range: 1 through 65 536 */
export const maximumSeed = 65_536
export const isSeed = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= maximumSeed

/** The pair’s path below the results root: each seed folder of a cell holds one take, named so a copied file still says what it shows. */
export const resultStem = ({corpusId, styleId, modelId, seed}: {corpusId: string; styleId: string; modelId: string; seed: number}) => [corpusId, styleId, modelId, String(seed), `${corpusId}_${styleId}`]
