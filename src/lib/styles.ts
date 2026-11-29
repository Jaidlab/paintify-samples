import type {Attribute} from './defaultAttributes.ts'
import type {Arrayable} from 'type-fest'

export type StyleOptions = {
  /** Extra instructions appended after the artwork description. */
  instruction?: string
  /** Defaults to the default attributes. */
  attributes?: Arrayable<Attribute>
  /** Defaults to `artwork`. */
  noun?: string
  /** Placed right before the noun, after the attributes and any additional attributes. */
  suffixAttributes?: Arrayable<Attribute>
}

/** Style options, or just the attributes of an artwork. */
export type Style = Arrayable<Attribute> | StyleOptions

const styles = {
  painting: {
    suffixAttributes: 'artistic',
    noun: 'painting',
  },
  oil: {
    suffixAttributes: ['skillfully made', 'oil'],
    noun: 'painting',
  },
  watercolor: {
    suffixAttributes: 'wet-on-wet watercolor',
    noun: 'painting',
  },
  impressionist: {
    suffixAttributes: 'impressionist',
    noun: 'painting',
  },
  impasto: {
    suffixAttributes: ['heavily textured', 'impasto'],
    noun: 'painting',
  },
  abstract: {
    suffixAttributes: ['color-field', 'expressionist', 'abstract'],
  },
  '3d': {
    suffixAttributes: ['detailed', 'semi-realistic', 'Pixar-style', '3D'],
    noun: 'render',
  },
  hyperrealistic: {
    suffixAttributes: ['extremely detailed', 'hyper-realistic'],
    noun: 'image',
    instruction: 'Keep the exact same shapes, angles and proportions.',
  },
  svg: {
    suffixAttributes: ['minimalistic', 'artistic'],
    noun: 'illustration',
    instruction: 'Use SVG-friendly flat shapes, primarily triangular and quadrilateral polygons.',
  },
} satisfies Record<string, Style>

export type StyleId = keyof typeof styles

export default styles
