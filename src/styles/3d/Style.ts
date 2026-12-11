import {ArtworkStyle} from '../base/ArtworkStyle.ts'

export class ThreeDStyle extends ArtworkStyle {
  readonly id = '3d'
  override readonly suffixAttributes = ['detailed', 'semi-realistic', 'Pixar-style', '3D']
  override readonly noun = 'render'
}
