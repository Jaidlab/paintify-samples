import {PromptStyle} from '../base/PromptStyle.ts'

export class MsPaintStyle extends PromptStyle {
  readonly id = 'ms_paint'
  readonly prompt = 'Please redraw this as a crude, hilariously bad MS Paint doodle made in two minutes with a mouse: shaky one-pixel outlines, wrong proportions, flat bucket-filled colors leaking through gaps, spray can scribbles and jagged aliased edges'
}
