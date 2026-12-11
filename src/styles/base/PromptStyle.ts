import {Style} from './Style.ts'

/** Asks with a fixed prompt of its own instead of describing an artwork, so attributes don’t apply. Sampled prompts are `GraphStyle`s. */
export abstract class PromptStyle extends Style {
  abstract readonly prompt: string

  makePrompt() {
    return this.prompt
  }
}
