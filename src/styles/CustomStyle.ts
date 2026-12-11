import {ArtworkStyle} from './base/ArtworkStyle.ts'

/** An artwork style made up on the spot, like `makePrompt({style: {noun: 'drawing'}})`. */
export class CustomStyle extends ArtworkStyle {
  readonly id = 'custom'
}
