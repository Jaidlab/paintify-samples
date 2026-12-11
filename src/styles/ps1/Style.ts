import type {Sentence} from 'text-graph'

import {maybe, space} from '../../lib/sentence.ts'
import {GraphStyle} from '../base/GraphStyle.ts'

export class Ps1Style extends GraphStyle {
  readonly id = 'ps1'

  getStyle(): Sentence {
    return [
      ['to', 'into'],
      space,
      maybe('cheap'),
      space,
      ['low-poly', 'lowpoly', 'low poly'],
      space,
      maybe('retro'),
      space,
      maybe('3D'),
      space,
      ['graphics', 'visuals', 'optics'],
      space,
      'like',
      space,
      {token: 'a'},
      space,
      maybe('old'),
      space,
      ['PlayStation 1', 'PS1'],
      space,
      'game',
      space,
      maybe('screenshot', 'world', 'scene'),
    ]
  }
}
