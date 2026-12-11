import {ArtworkStyle} from '../base/ArtworkStyle.ts'

export class ImpastoStyle extends ArtworkStyle {
  readonly id = 'impasto'
  override readonly suffixAttributes = ['heavily textured', 'impasto']
  override readonly noun = 'painting'
}
