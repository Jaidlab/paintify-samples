import {ArtworkStyle} from '../base/ArtworkStyle.ts'

export class HyperrealisticStyle extends ArtworkStyle {
  readonly id = 'hyperrealistic'
  override readonly suffixAttributes = ['extremely detailed', 'hyper-realistic']
  override readonly noun = 'image'
  override readonly instruction = 'Keep the exact same shapes, angles and proportions.'
}
