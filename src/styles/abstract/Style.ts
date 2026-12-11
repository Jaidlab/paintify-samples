import {ArtworkStyle} from '../base/ArtworkStyle.ts'

export class AbstractArtStyle extends ArtworkStyle {
  readonly id = 'abstract'
  override readonly suffixAttributes = ['color-field', 'expressionist', 'abstract']
}
