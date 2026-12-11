import type {Arrayable} from 'type-fest'

import type {Attribute} from '../lib/defaultAttributes.ts'
import type {ArtworkStyleOptions} from './base/ArtworkStyle.ts'

import {ThreeDStyle} from './3d/Style.ts'
import {AbstractArtStyle} from './abstract/Style.ts'
import {Style} from './base/Style.ts'
import {ChaosStyle} from './chaos/Style.ts'
import {ClaymationStyle} from './claymation/Style.ts'
import {CorporateMemphisStyle} from './corporate_memphis/Style.ts'
import {CubismStyle} from './cubism/Style.ts'
import {CustomStyle} from './CustomStyle.ts'
import {EnhanceStyle} from './enhance/Style.ts'
import {FauvismStyle} from './fauvism/Style.ts'
import {FrutigerAeroStyle} from './frutiger_aero/Style.ts'
import {HyperrealisticStyle} from './hyperrealistic/Style.ts'
import {ImpastoStyle} from './impasto/Style.ts'
import {ImpressionistStyle} from './impressionist/Style.ts'
import {KnifeDripStyle} from './knife_drip/Style.ts'
import {MsPaintStyle} from './ms_paint/Style.ts'
import {OilStyle} from './oil/Style.ts'
import {PaintingStyle} from './painting/Style.ts'
import {PlanesStyle} from './planes/Style.ts'
import {PopArtStyle} from './pop_art/Style.ts'
import {PropagandaStyle} from './propaganda/Style.ts'
import {Ps1Style} from './ps1/Style.ts'
import {RenaissanceStyle} from './renaissance/Style.ts'
import {StainedGlassStyle} from './stained_glass/Style.ts'
import {SvgStyle} from './svg/Style.ts'
import {SynthwaveStyle} from './synthwave/Style.ts'
import {UncannyStyle} from './uncanny/Style.ts'
import {WatercolorStyle} from './watercolor/Style.ts'

/** Every preset, in the order that `--all-styles` sweeps them and the review shows them: the artwork styles, then the standalone prompts. */
const presets = [
  new PaintingStyle,
  new OilStyle,
  new WatercolorStyle,
  new ImpressionistStyle,
  new ImpastoStyle,
  new AbstractArtStyle,
  new ThreeDStyle,
  new HyperrealisticStyle,
  new SvgStyle,
  new EnhanceStyle,
  new Ps1Style,
  new ChaosStyle,
  new PlanesStyle,
  new KnifeDripStyle,
  new PropagandaStyle,
  new ClaymationStyle,
  new MsPaintStyle,
  new PopArtStyle,
  new CubismStyle,
  new StainedGlassStyle,
  new CorporateMemphisStyle,
  new FrutigerAeroStyle,
  new SynthwaveStyle,
  new UncannyStyle,
  new FauvismStyle,
  new RenaissanceStyle,
]

type Preset = (typeof presets)[number]

export type StyleId = Preset['id']

/** A preset ID, a style, or the options or attributes of an artwork style made up on the spot. A string that is no preset ID is a single attribute. */
export type StyleInput = Arrayable<Attribute> | ArtworkStyleOptions | Style | StyleId

export const styleIds: ReadonlyArray<StyleId> = presets.map(style => style.id)

/** The presets by ID, in order. */
export const styles = Object.fromEntries(presets.map(style => [style.id, style])) as {[Item in Preset as Item['id']]: Item}

export const isStyleId = (value: unknown): value is StyleId => typeof value === 'string' && Object.hasOwn(styles, value)

const isArtworkStyleOptions = (style: StyleInput): style is ArtworkStyleOptions => typeof style === 'object' && !Array.isArray(style) && !Object.hasOwn(style, 'word')

/** The style an input names or describes, `painting` by default. */
export const resolveStyle = (style: StyleInput = 'painting'): Style => {
  if (style instanceof Style) return style
  if (isStyleId(style)) return styles[style]
  return new CustomStyle(isArtworkStyleOptions(style) ? style : {attributes: style})
}

export {ArtworkStyle, normalizeAttribute} from './base/ArtworkStyle.ts'
export type {ArtworkPromptOptions, ArtworkStyleOptions} from './base/ArtworkStyle.ts'
export {GraphStyle} from './base/GraphStyle.ts'
export {PromptStyle} from './base/PromptStyle.ts'
export {Style} from './base/Style.ts'
export type {PromptOptions} from './base/Style.ts'
export {CustomStyle} from './CustomStyle.ts'
