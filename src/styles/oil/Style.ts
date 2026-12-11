import {ArtworkStyle} from '../base/ArtworkStyle.ts'

export class OilStyle extends ArtworkStyle {
  readonly id = 'oil'
  override readonly suffixAttributes = ['skillfully made', 'oil']
  override readonly noun = 'painting'
}
