import type {CustomSample, JoinSegment, Segment, Sentence} from 'text-graph'

/** a space between two words that only appears when text survives on both sides, so an omitted word leaves no double space */
export const space = {joiner: ' '} as const satisfies JoinSegment

/** a blank line between two paragraphs that only appears when text survives on both sides */
export const paragraph = {joiner: '\n\n'} as const satisfies JoinSegment

const isSentence = (value: Segment | Sentence): value is Sentence => Array.isArray(value)

/** an array becomes a sequence of segments instead of a list sample, which could only hold strings */
const toSegment = (segment: Segment | Sentence): Segment => (isSentence(segment) ? {sequence: segment} : segment)

/** one of the segments, all equally likely; an array is a sequence of segments, not a list sample */
export const oneOf = (...segments: Array<Segment | Sentence>): CustomSample => ({items: segments.map(toSegment)})

/** nothing or one of the segments, all equally likely */
export const maybe = (...segments: Array<Segment | Sentence>): CustomSample => oneOf(null, ...segments)
