import type tinyhand from 'tinyhand'

export type AttributeOptions = {
  /** Whether a leading attribute takes “an”. Defaults to whether the word starts with a vowel, so set it for words like `ukiyo-e` or `hour-long`. */
  an?: boolean
  word: string
}

/** An adjective of the style, or the word alone. */
export type Attribute = tinyhand.Wrap<'word', AttributeOptions>

const defaultAttributes: Array<Attribute> = [
  'beautiful',
  'high-quality',
  'skillfully crafted',
]

export default defaultAttributes
