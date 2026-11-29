import type {Arrayable} from 'type-fest'

import type {Attribute, AttributeOptions} from './lib/defaultAttributes.ts'
import type {Style, StyleId, StyleOptions} from './lib/styles.ts'

import flattenString from 'flatten-string'
import tinyhand from 'tinyhand'

import defaultAttributes from './lib/defaultAttributes.ts'
import styles from './lib/styles.ts'

type Options = {
  /** Inserted after the attributes and before the suffix attributes. */
  additionalAttributes?: Array<Attribute>
  /** Replaces the attributes of the style while keeping its suffix attributes, like `oil`. */
  attributes?: Array<Attribute>
  keepBackground?: boolean
  keepSubject?: boolean
  /** A preset ID or a custom style. A string that is no preset ID is taken as a single attribute of an artwork. */
  style?: Style | StyleId
}

const isStyleId = (value: unknown): value is StyleId => typeof value === 'string' && Object.hasOwn(styles, value)

const isStyleOptions = (style: Style): style is StyleOptions => typeof style === 'object' && !Array.isArray(style) && !Object.hasOwn(style, 'word')

const toArray = (value: Arrayable<Attribute> | undefined): Array<Attribute> => value === undefined ? [] : [value].flat()

export const normalizeAttribute = (attribute: Attribute): Required<AttributeOptions> => {
  // word has to be destructured first because the default of an reads it
  const {word, an = /^[aeiou]/i.test(word)} = tinyhand('word', attribute)
  return {an, word}
}

export const resolveStyle = (style: Style | StyleId = 'painting') => {
  const options: StyleOptions = isStyleId(style) ? styles[style] : isStyleOptions(style) ? style : {attributes: style}
  return {
    attributes: options.attributes === undefined ? defaultAttributes : toArray(options.attributes),
    noun: options.noun ?? 'artwork',
    instruction: options.instruction,
    suffixAttributes: toArray(options.suffixAttributes),
  }
}

export default (options?: Options) => {
  const keepBackground = options?.keepBackground ?? true
  let keepBackgroundPart = ''
  if (!keepBackground) {
    keepBackgroundPart = ' However, you are encouraged to add a background to it, anything that fits the style and subject.'
  }
  let keepSubjectPart = ''
  const keepSubject = options?.keepSubject ?? true
  if (keepSubject) {
    keepSubjectPart = ' while keeping the original subject intact'
  }
  const style = resolveStyle(options?.style)
  const attributes = [
    ...options?.attributes ?? style.attributes,
    ...options?.additionalAttributes ?? [],
    ...style.suffixAttributes,
  ]
  const words = [...attributes, style.noun].map(normalizeAttribute)
  const article = words[0]!.an ? 'an' : 'a'
  const instruction = style.instruction ? `. ${style.instruction}` : ''
  return `Please restyle this image${keepSubjectPart}.${keepBackgroundPart} The output should be ${article} ${flattenString.spaced(words.map(({word}) => word))}${instruction}`
}
