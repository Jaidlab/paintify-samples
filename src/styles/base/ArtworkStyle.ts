import type {Sentence} from 'text-graph'
import type {Arrayable} from 'type-fest'

import type {Attribute, AttributeOptions} from '../../lib/defaultAttributes.ts'
import type {PromptOptions} from './Style.ts'

import tinyhand from 'tinyhand'

import defaultAttributes from '../../lib/defaultAttributes.ts'
import {space} from '../../lib/sentence.ts'
import {GraphStyle} from './GraphStyle.ts'

/** What an artwork style takes for one take, in addition to the seed. */
export type ArtworkPromptOptions = PromptOptions & {
  /** Inserted after the attributes and before the suffix attributes. */
  additionalAttributes?: ReadonlyArray<Attribute>
  /** Replaces the attributes of the style while keeping its suffix attributes, like `oil`. */
  attributes?: ReadonlyArray<Attribute>
  /** Defaults to `true`. Otherwise, the prompt invites the model to add a background. */
  keepBackground?: boolean
  /** Defaults to `true`, which asks to keep the original subject intact. */
  keepSubject?: boolean
}

export type ArtworkStyleOptions = {
  /** Defaults to the default attributes. */
  attributes?: Arrayable<Attribute>
  /** Extra instructions appended after the artwork description. */
  instruction?: string
  /** Defaults to `artwork`. */
  noun?: string
  /** Placed right before the noun, after the attributes and any additional attributes. */
  suffixAttributes?: Arrayable<Attribute>
}

const toArray = (value: Arrayable<Attribute> | undefined): Array<Attribute> => value === undefined ? [] : [value].flat()

export const normalizeAttribute = (attribute: Attribute): Required<AttributeOptions> => {
  // word has to be destructured first because the default of an reads it
  const {word, an = /^[aeiou]/i.test(word)} = tinyhand('word', attribute)
  return {an, word}
}

/** Asks to restyle the image as an artwork described by attributes and a noun, like “a beautiful high-quality skillfully crafted oil painting”. Its wording is fixed, so every seed gets the same prompt. */
export abstract class ArtworkStyle extends GraphStyle<ArtworkPromptOptions> {
  /** Leads the description. The `attributes` option of a prompt replaces them. */
  readonly attributes: ReadonlyArray<Attribute>
  readonly instruction: string | undefined
  readonly noun: string
  readonly suffixAttributes: ReadonlyArray<Attribute>

  /** Presets override the fields instead. The options are for styles made up on the spot. */
  constructor(options: ArtworkStyleOptions = {}) {
    super()
    this.attributes = options.attributes === undefined ? defaultAttributes : toArray(options.attributes)
    this.instruction = options.instruction
    this.noun = options.noun ?? 'artwork'
    this.suffixAttributes = toArray(options.suffixAttributes)
  }

  override getInstructionObject() {
    return 'this image'
  }

  /** A whole sentence that ends after the image, or after the request to keep its subject. */
  override getInstructionStart({keepSubject = true}: ArtworkPromptOptions = {}): Sentence {
    return [
      ...super.getInstructionStart(),
      ...keepSubject ? [space, 'while keeping the original subject intact'] : [],
      '.',
    ]
  }

  override getInstructionWords() {
    return ['restyle']
  }

  getStyle({additionalAttributes = [], attributes = this.attributes, keepBackground = true}: ArtworkPromptOptions = {}): Sentence {
    const words = [...attributes, ...additionalAttributes, ...this.suffixAttributes, this.noun].map(normalizeAttribute)
    return [
      keepBackground ? null : 'However, you are encouraged to add a background to it, anything that fits the style and subject.',
      space,
      'The output should be',
      space,
      {token: 'a'},
      space,
      // The article follows each attribute’s own idea of whether it takes “an”.
      ...words.flatMap(({word, an}, index) => [...index ? [space] : [], {text: word, an}]),
      ...this.instruction ? ['.', space, this.instruction] : [],
    ]
  }
}
