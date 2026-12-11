import {ArtworkStyle} from '../base/ArtworkStyle.ts'

export class SvgStyle extends ArtworkStyle {
  readonly id = 'svg'
  override readonly suffixAttributes = ['minimalistic', 'artistic']
  override readonly noun = 'illustration'
  override readonly instruction = 'Use SVG-friendly flat shapes, primarily triangular and quadrilateral polygons.'
}
