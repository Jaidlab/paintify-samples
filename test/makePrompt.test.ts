import type {ListSample, Segment, Sentence} from 'text-graph'

import {expect, test} from 'bun:test'
import makePrompt from '#src/makePrompt.ts'
import {ArtworkStyle, GraphStyle, normalizeAttribute, PromptStyle, styleIds, styles, type StyleId} from '#src/styles/index.ts'

test('normalizes attributes to a word with its article', () => {
  expect(normalizeAttribute('oil')).toEqual({an: true, word: 'oil'})
  expect(normalizeAttribute('Impasto')).toEqual({an: true, word: 'Impasto'})
  expect(normalizeAttribute('vibrant')).toEqual({an: false, word: 'vibrant'})
  expect(normalizeAttribute({word: 'ukiyo-e'})).toEqual({an: true, word: 'ukiyo-e'})
  expect(normalizeAttribute({an: false, word: 'ukiyo-e'})).toEqual({an: false, word: 'ukiyo-e'})
  expect(normalizeAttribute({an: true, word: 'hour-long'})).toEqual({an: true, word: 'hour-long'})
})

test('defaults to an artistic painting and preserves the subject', () => {
  expect(makePrompt()).toBe('Please restyle this image while keeping the original subject intact. The output should be a beautiful high-quality skillfully crafted artistic painting')
  expect(makePrompt({})).toBe(makePrompt())
})

type ArtworkStyleId = {[Id in StyleId]: (typeof styles)[Id] extends ArtworkStyle ? Id : never}[StyleId]
const expectedStyles = {
  painting: 'artistic painting',
  oil: 'skillfully made oil painting',
  watercolor: 'wet-on-wet watercolor painting',
  impressionist: 'impressionist painting',
  impasto: 'heavily textured impasto painting',
  abstract: 'color-field expressionist abstract artwork',
  '3d': 'detailed semi-realistic Pixar-style 3D render',
  hyperrealistic: 'extremely detailed hyper-realistic image. Keep the exact same shapes, angles and proportions.',
  svg: 'minimalistic artistic illustration. Use SVG-friendly flat shapes, primarily triangular and quadrilateral polygons.',
} satisfies Record<ArtworkStyleId, string>

for (const style of Object.keys(expectedStyles) as Array<keyof typeof expectedStyles>) {
  test(`supports the ${style} style`, () => {
    expect(makePrompt({style})).toEndWith(`a beautiful high-quality skillfully crafted ${expectedStyles[style]}`)
  })
}

for (const style of styleIds) {
  const preset = styles[style]
  if (preset instanceof ArtworkStyle) continue
  test(`${style} uses its standalone prompt without an artistic restyle`, () => {
    const seed = 'take'
    const prompt = preset instanceof PromptStyle ? preset.prompt : preset.getGraph().generate(seed)
    expect(makePrompt({style, seed})).toBe(prompt)
    expect(makePrompt({style, seed, attributes: ['painterly']})).toBe(prompt)
  })
}

test('ps1 samples every option reproducibly', () => {
  // The wording as slots of options, with '' for left-out words. “old” shares a slot with the article it turns into “an”.
  const objects = ['', 'it', ...['this', 'the', 'the provided', 'the given'].flatMap(determiner => ['input', 'image'].map(noun => `${determiner} ${noun}`))]
  const slots = [['Please'], ['restyle', 'change', 'transform', 'convert'], objects, ['to', 'into'], ['', 'cheap'], ['low-poly', 'lowpoly', 'low poly'], ['', 'retro'], ['', '3D'], ['graphics', 'visuals', 'optics'], ['like'], ['a', 'an old'], ['PlayStation 1', 'PS1'], ['game'], ['', 'screenshot', 'world', 'scene']]
  const choicesByWording = new Map<string, string[]>()
  const combinations = slots.reduce<string[][]>((partials, slot) => partials.flatMap(partial => slot.map(option => [...partial, option])), [[]])
  for (const choices of combinations) {
    choicesByWording.set(choices.filter(Boolean).join(' '), choices)
  }
  // Every combination reads differently.
  expect(choicesByWording.size).toBe(92_160)
  const chosen = slots.map(() => new Set<string>())
  const unexpected: string[] = []
  for (let seed = 1; seed <= 1000; seed++) {
    const prompt = makePrompt({style: 'ps1', seed})
    expect(makePrompt({style: 'ps1', seed})).toBe(prompt)
    const choices = choicesByWording.get(prompt)
    if (!choices) {
      unexpected.push(prompt)
      continue
    }
    for (const [index, option] of choices.entries()) chosen[index]!.add(option)
  }
  expect(unexpected).toEqual([])
  expect(chosen.map(options => [...options].sort())).toEqual(slots.map(slot => slot.toSorted()))
})

const isListSample = (segment: Exclude<Segment, null | string>): segment is ListSample => Array.isArray(segment)

/** The keys of every segment that emits text of its own, in the form text-graph gives fragment IDs. Joiners and affixes don’t count. */
const findTextKeys = (sentence: Sentence) => {
  const keys: string[] = []
  const visit = (segment: Segment, id: number[]) => {
    if (segment === null || segment === '') return
    if (typeof segment === 'string') {
      keys.push(id.join('.'))
      return
    }
    if (isListSample(segment)) {
      for (const [index, entry] of segment.entries()) visit(entry, [...id, index])
      return
    }
    const children = 'items' in segment ? segment.items : 'sequence' in segment ? segment.sequence : undefined
    if (children) {
      for (const [index, child] of children.entries()) visit(child, [...id, index])
      return
    }
    if ('token' in segment || 'text' in segment && segment.text) keys.push(id.join('.'))
  }
  for (const [index, segment] of sentence.entries()) visit(segment, [index])
  return keys
}

for (const style of styleIds) {
  const preset = styles[style]
  if (!(preset instanceof GraphStyle)) continue
  const graph = preset.getGraph()
  test(`${style} can choose every option and spaces its words cleanly`, () => {
    const emitted = new Set<string>()
    // Double spaces, or whitespace at either end or around a line break
    let malformedCount = 0
    const malformed: string[] = []
    for (let seed = 1; seed <= 2000; seed++) {
      const result = graph.trace(seed)
      if (/ {2}|^\s|\s$| \n|\n /.test(result.text)) {
        malformedCount++
        if (malformed.length < 3) malformed.push(result.text)
      }
      for (const fragment of result.fragments) emitted.add(fragment.id.join('.'))
    }
    expect({malformedCount, malformed}).toEqual({malformedCount: 0, malformed: []})
    expect(findTextKeys(graph.sentence).filter(key => !emitted.has(key))).toEqual([])
  })
}

test('retains the new style characteristics when replacing default attributes', () => {
  expect(makePrompt({style: '3d', attributes: []})).toEndWith('a detailed semi-realistic Pixar-style 3D render')
  expect(makePrompt({style: 'hyperrealistic', attributes: ['sharp']})).toEndWith('a sharp extremely detailed hyper-realistic image. Keep the exact same shapes, angles and proportions.')
  expect(makePrompt({style: 'svg', attributes: []})).toEndWith('a minimalistic artistic illustration. Use SVG-friendly flat shapes, primarily triangular and quadrilateral polygons.')
})

test('attributes replace the defaults but keep the style’s own attributes', () => {
  expect(makePrompt({style: 'oil', attributes: ['vibrant']})).toEndWith(' a vibrant skillfully made oil painting')
  expect(makePrompt({attributes: ['dimensional', 'well-balanced', 'bold']})).toEndWith(' a dimensional well-balanced bold artistic painting')
  expect(makePrompt({attributes: []})).toEndWith(' an artistic painting')
})

test('additional attributes retain and follow the defaults', () => {
  expect(makePrompt({additionalAttributes: ['vibrant', 'textured']})).toEndWith(' a beautiful high-quality skillfully crafted vibrant textured artistic painting')
  expect(makePrompt({additionalAttributes: []})).toBe(makePrompt())
  expect(makePrompt({attributes: undefined, additionalAttributes: ['vibrant']})).toEndWith(' a beautiful high-quality skillfully crafted vibrant artistic painting')
})

test('additional attributes follow replacement attributes', () => {
  const attributes = ['vibrant']
  const additionalAttributes = ['textured', 'expressive']
  expect(makePrompt({attributes, additionalAttributes})).toEndWith(' a vibrant textured expressive artistic painting')
  expect(attributes).toEqual(['vibrant'])
  expect(additionalAttributes).toEqual(['textured', 'expressive'])
  expect(makePrompt({attributes: [], additionalAttributes: ['vibrant']})).toEndWith(' a vibrant artistic painting')
  expect(makePrompt({attributes: ['vibrant'], additionalAttributes: []})).toBe(makePrompt({attributes: ['vibrant']}))
  expect(makePrompt({attributes: [], additionalAttributes: []})).toBe(makePrompt({attributes: []}))
})

test('supports custom styles', () => {
  expect(makePrompt({style: {attributes: ['moody', 'noir'], noun: 'illustration'}})).toEndWith(' a moody noir illustration')
  expect(makePrompt({style: {attributes: [], noun: 'illustration'}})).toEndWith(' an illustration')
  expect(makePrompt({style: {attributes: ['moody'], noun: 'illustration'}, additionalAttributes: ['vibrant']})).toEndWith(' a moody vibrant illustration')
})

test('custom styles without attributes use the defaults', () => {
  expect(makePrompt({style: {noun: 'drawing', suffixAttributes: 'charcoal'}})).toEndWith(' a beautiful high-quality skillfully crafted charcoal drawing')
  expect(makePrompt({style: {noun: 'drawing'}})).toEndWith(' a beautiful high-quality skillfully crafted drawing')
  expect(makePrompt({style: {}})).toEndWith(' a beautiful high-quality skillfully crafted artwork')
})

test('suffix attributes stay right before the noun', () => {
  const style = {attributes: 'moody', noun: 'print', suffixAttributes: ['ukiyo-e', 'woodblock']}
  expect(makePrompt({style})).toEndWith(' a moody ukiyo-e woodblock print')
  expect(makePrompt({style, attributes: ['calm'], additionalAttributes: ['vibrant']})).toEndWith(' a calm vibrant ukiyo-e woodblock print')
  expect(makePrompt({style: {attributes: [], noun: 'print', suffixAttributes: {word: 'ukiyo-e', an: false}}})).toEndWith(' a ukiyo-e print')
})

test('falls back to artwork when no noun is given', () => {
  expect(makePrompt({style: {attributes: ['surreal']}})).toEndWith(' a surreal artwork')
  expect(makePrompt({style: ['surreal', 'collage']})).toEndWith(' a surreal collage artwork')
  expect(makePrompt({style: 'surreal'})).toEndWith(' a surreal artwork')
  expect(makePrompt({style: {attributes: []}})).toEndWith(' an artwork')
})

test('picks the indefinite article from the first word', () => {
  expect(makePrompt({style: 'expressionist'})).toEndWith(' an expressionist artwork')
  expect(makePrompt({style: {word: 'ukiyo-e', an: false}})).toEndWith(' a ukiyo-e artwork')
  expect(makePrompt({style: {attributes: [{word: 'hour-long', an: true}, 'study'], noun: 'sketch'}})).toEndWith(' an hour-long study sketch')
  expect(makePrompt({style: 'impressionist', attributes: []})).toEndWith(' an impressionist painting')
})

test('only preserves the subject when requested', () => {
  expect(makePrompt({keepSubject: true})).toContain('while keeping the original subject intact')
  expect(makePrompt({keepSubject: false})).toStartWith('Please restyle this image.')
  expect(makePrompt({keepSubject: false})).not.toContain('keeping the original subject intact')
})

test('only invites a new background when allowed', () => {
  expect(makePrompt({keepBackground: false})).toContain('you are encouraged to add a background')
  expect(makePrompt({keepBackground: true})).not.toContain('add a background')
  expect(makePrompt()).not.toContain('add a background')
})
