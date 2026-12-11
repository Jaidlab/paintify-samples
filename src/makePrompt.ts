import type {ArtworkPromptOptions, StyleInput} from './styles/index.ts'

import {resolveStyle} from './styles/index.ts'

/** The options of every kind of style. A style uses those that apply to it, so a standalone prompt only uses the seed. */
type Options = ArtworkPromptOptions & {
  /** A preset ID, a style or a custom style, `painting` by default. A string that is no preset ID is taken as a single attribute of an artwork. */
  style?: StyleInput
}

/** The prompt of a style for one take. */
export default ({style, ...options}: Options = {}) => resolveStyle(style).makePrompt(options)
