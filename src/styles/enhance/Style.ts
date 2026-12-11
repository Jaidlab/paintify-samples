import type {Sentence} from 'text-graph'

import {maybe, paragraph, space} from '../../lib/sentence.ts'
import {GraphStyle} from '../base/GraphStyle.ts'

export class EnhanceStyle extends GraphStyle {
  readonly id = 'enhance'

  override getInstructionWords() {
    return ['output', 'redo', 'recreate', 'remake', 'remaster', 'make']
  }

  getStyle(): Sentence {
    return [
      ['in', 'with'],
      space,
      {items: ['perfect', 'sharp', 'clean', 'crisp', 'good', 'enhanced', 'detailed', 'clear'], count: {min: 1, max: 3}, joiner: ', '},
      space,
      maybe('HD', 'high'),
      space,
      'quality',
      paragraph,
      maybe([
        ['Recover', 'Restore'],
        space,
        {items: ['fine details', 'contrast', 'fidelity'], count: {min: 1, max: 3}},
        space,
        maybe([
          'and',
          space,
          ['repair', 'fix'],
          space,
          {items: ['unintended deformations', 'compression artifacts'], count: {min: 1, max: 2}},
          space,
          maybe([
            ['where', 'when', 'if'],
            space,
            ['applicable', 'needed', 'appropriate', 'required'],
          ]),
        ]),
      ]),
    ]
  }
}
