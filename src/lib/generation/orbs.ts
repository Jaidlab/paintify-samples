import {homedir} from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'

const slopRoot = path.join(homedir(), 'git/slop.gallery')

/** what generation needs of a Slop Gallery prompt orb: its identity and the prompt it asks in the environment of a seed */
export type PromptOrb = {id: string; title: string; prompt(seed: number): string}

/**
 * Load the prompt orbs of a trusted local Slop Gallery checkout from its registry, so every orb asks with its own `prompt(seed)`, rolled or fixed.
 * This evaluates the gallery’s orb modules, which are trusted repository sources, not external input or downloaded scripts.
 */
export async function loadPromptOrbs(galleryRoot = slopRoot): Promise<PromptOrb[]> {
  const registry = path.join(galleryRoot, 'src/orbs/index.ts')
  const {promptOrbs} = await import(pathToFileURL(registry).href) as {promptOrbs?: unknown}
  if (!Array.isArray(promptOrbs) || !promptOrbs.length) throw new Error('Could not read the promptOrbs registry: ' + registry)
  for (const orb of promptOrbs as Partial<PromptOrb>[]) {
    if (!/^[a-z0-9_-]+$/.test(orb.id ?? '') || typeof orb.title !== 'string' || typeof orb.prompt !== 'function') throw new Error('Invalid prompt orb: ' + String(orb.id))
  }
  const orbs = promptOrbs as PromptOrb[]
  if (new Set(orbs.map(orb => orb.id)).size !== orbs.length) throw new Error('Duplicate Orb IDs')
  return orbs
}

/** The orb’s prompt for a take’s seed, which must be one Slop Gallery could have rolled. */
export function orbPrompt(orb: PromptOrb, seed: number) {
  const prompt = orb.prompt(seed)
  if (typeof prompt !== 'string' || !prompt.trim() || /\bundefined\b/.test(prompt)) throw new Error('Invalid prompt: ' + orb.id)
  return prompt
}
