import {ArtworkStyle} from '../base/ArtworkStyle.ts'

export class WatercolorStyle extends ArtworkStyle {
  readonly id = 'watercolor'
  override readonly suffixAttributes = ['wet-on-wet watercolor']
  override readonly noun = 'painting'
}
