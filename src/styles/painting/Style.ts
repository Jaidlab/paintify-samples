import {ArtworkStyle} from '../base/ArtworkStyle.ts'

export class PaintingStyle extends ArtworkStyle {
  readonly id = 'painting'
  override readonly suffixAttributes = ['artistic']
  override readonly noun = 'painting'
}
