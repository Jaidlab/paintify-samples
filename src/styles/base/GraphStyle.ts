import type {PromptOptions} from './Style.ts'
import type {Segment, Sentence} from 'text-graph'

import TextGraph from 'text-graph'

import {maybe, oneOf, space} from '../../lib/sentence.ts'
import {Style} from './Style.ts'

/**
 * Asks with a prompt built as a `TextGraph`: an instruction start like “Please restyle this image”, then what the style asks for, written with the helpers in `src/lib/sentence.ts`. Sampled parts word every seed differently.
 *
 * `Options` are what the style takes for one take. The graph is built from them on every call, which takes a few microseconds.
 */
export abstract class GraphStyle<Options extends PromptOptions = PromptOptions> extends Style {
  /** The instruction start, a space and the style. */
  getGraph(options?: Options) {
    return new TextGraph([...this.getInstructionStart(options), space, ...this.getStyle(options)])
  }

  /** What the instruction refers to, like “it”, “this image” or “the provided input”, or sometimes nothing. Override it with `null` to never name it. */
  getInstructionObject(): Segment {
    return maybe('it', [
      oneOf('this', [
        'the',
        space,
        maybe('provided', 'given'),
      ]),
      space,
      ['input', 'image'],
    ])
  }

  /** The start of the prompt, like “Please restyle this image” or “Please change the given input”, made of a verb and an object. Subclasses that override it receive the options of the take. */
  getInstructionStart(options?: Options): Sentence {
    return [
      'Please',
      space,
      this.getInstructionWords(),
      space,
      this.getInstructionObject(),
    ]
  }

  /** The verbs that the instruction start picks from. Override it to ask differently. */
  getInstructionWords(): ReadonlyArray<string> {
    return ['restyle', 'change', 'transform', 'convert']
  }

  /** What the prompt asks for after the instruction start, like “in crisp HD quality”. */
  abstract getStyle(options?: Options): Sentence

  makePrompt(options?: Options) {
    return this.getGraph(options).generate(options?.seed)
  }
}
