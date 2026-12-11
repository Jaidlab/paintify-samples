import type {Options} from './options.ts'
import type {StyleId} from '../../styles/index.ts'
import makePrompt from '../../makePrompt.ts'
import {loadPromptOrbs, orbPrompt} from './orbs.ts'

export type Variant = {kind: 'style' | 'orb' | 'prompt'; id: string; title: string; prompt: string}

/** The variants of one take. The seed picks the wording of sampled styles and Orbs, so every input and model of a seed gets the same prompt, as in a Slop Gallery environment. */
export async function variantsFor(options: Options): Promise<(fallback: StyleId, seed: number) => Variant[]> {
  if (options.prompt !== undefined) {
    const custom: Variant = {kind: 'prompt', id: options.promptId ?? 'custom', title: options.promptId ?? 'Custom prompt', prompt: options.prompt}
    return () => [custom]
  }
  const orbMode = options.allOrbs || options.orbs.length > 0
  const orbs = orbMode ? await loadPromptOrbs(options.galleryDir) : []
  for (const id of options.orbs) if (!orbs.some(orb => orb.id === id)) throw new Error('Unknown Orb: ' + id)
  if (orbMode && !options.styles.length && options.attributes) throw new Error('--attributes requires a style variant')
  const selectedOrbs = orbs.filter(orb => options.allOrbs || options.orbs.includes(orb.id))
  return (fallback, seed) => [
    ...(options.styles.length || orbMode ? options.styles : [fallback]).map(id => ({kind: 'style' as const, id, title: id, prompt: makePrompt({style: id, attributes: options.attributes, seed})})),
    ...selectedOrbs.map(orb => ({kind: 'orb' as const, id: orb.id, title: orb.title, prompt: orbPrompt(orb, seed)})),
  ]
}
