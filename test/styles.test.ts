import type {Sentence} from 'text-graph'

import {expect, test} from 'bun:test'
import path from 'node:path'
import {ArtworkStyle, CustomStyle, GraphStyle, isStyleId, PromptStyle, resolveStyle, type Style, styleIds, styles, type StyleId} from '#src/styles/index.ts'

test('every style folder holds one preset, registered under the folder’s name', async () => {
  const files = await Array.fromAsync(new Bun.Glob('*/Style.ts').scan({cwd: path.join(import.meta.dir, '../src/styles')}))
  const folders = files.map(file => file.split(/[/\\]/)[0]!).filter(folder => folder !== 'base')
  expect(folders.toSorted()).toEqual(styleIds.toSorted())
  for (const folder of folders) {
    const classes = Object.values(await import(`#src/styles/${folder}/Style.ts`) as Record<string, new () => Style>)
    expect(classes).toHaveLength(1)
    const [Preset] = classes as [new () => Style]
    expect(new Preset().id).toBe(folder)
    expect(styles[folder as StyleId]).toBeInstanceOf(Preset)
  }
})

test('presets are artwork styles first, then standalone prompts', () => {
  const kinds = styleIds.map(id => styles[id] instanceof ArtworkStyle ? 'artwork' : styles[id] instanceof GraphStyle || styles[id] instanceof PromptStyle ? 'standalone' : 'other')
  expect(kinds).toEqual(kinds.toSorted())
  expect(kinds).not.toContain('other')
  expect(Object.keys(styles)).toEqual([...styleIds])
})

test('resolves preset IDs, styles and custom styles', () => {
  expect(resolveStyle()).toBe(styles.painting)
  expect(resolveStyle('ps1')).toBe(styles.ps1)
  expect(resolveStyle(styles.oil)).toBe(styles.oil)
  expect(resolveStyle('surreal')).toMatchObject({id: 'custom', attributes: ['surreal'], noun: 'artwork'})
  expect(resolveStyle({word: 'ukiyo-e', an: false})).toMatchObject({attributes: [{word: 'ukiyo-e', an: false}]})
  expect(resolveStyle({noun: 'drawing', suffixAttributes: 'charcoal'})).toMatchObject({noun: 'drawing', suffixAttributes: ['charcoal']})
  expect(resolveStyle({})).toBeInstanceOf(CustomStyle)
  expect(isStyleId('custom')).toBe(false)
  expect(isStyleId('toString')).toBe(false)
})

test('graph styles only provide what follows the shared instruction start', () => {
  class RedoStyle extends GraphStyle {
    readonly id = 'redo'
    override getInstructionWords() {
      return ['redo', 'redraw']
    }
    getStyle(): Sentence {
      return ['in ink']
    }
  }
  class DefaultStyle extends GraphStyle {
    readonly id = 'default'
    getStyle(): Sentence {
      return []
    }
  }
  class NamelessStyle extends GraphStyle {
    readonly id = 'nameless'
    override getInstructionObject() {
      return null
    }
    getStyle(): Sentence {
      return ['to ink']
    }
  }
  const prompts = new Set(Array.from({length: 2000}, (_, seed) => new RedoStyle().makePrompt({seed})))
  for (const prompt of ['Please redo in ink', 'Please redraw it in ink', 'Please redo this image in ink', 'Please redo the given input in ink', 'Please redraw the provided image in ink']) {
    expect(prompts).toContain(prompt)
  }
  expect([...prompts].filter(prompt => !/^Please (?:redo|redraw) (?:\S+ )*in ink$/.test(prompt))).toEqual([])
  // Two verbs times nothing, “it”, “this” or “the” (optionally “provided” or “given”) with “input” or “image”
  expect(prompts.size).toBe(2 * (2 + 2 + 2 * 3))
  const verbs = new Set(Array.from({length: 500}, (_, seed) => new DefaultStyle().makePrompt({seed}).split(' ')[1]))
  expect(verbs).toEqual(new Set(['restyle', 'change', 'transform', 'convert']))
  expect(new Set(Array.from({length: 500}, (_, seed) => new NamelessStyle().makePrompt({seed})))).toEqual(new Set(['Please restyle to ink', 'Please change to ink', 'Please transform to ink', 'Please convert to ink']))
})

test('artwork styles are graph styles with a fixed wording that follows the options', () => {
  expect(styles.oil).toBeInstanceOf(GraphStyle)
  expect(new Set([1, 2, 'take'].map(seed => styles.oil.makePrompt({seed})))).toEqual(new Set([styles.oil.makePrompt()]))
  expect(styles.oil.getGraph({keepSubject: false, attributes: ['vibrant']}).generate(1)).toBe('Please restyle this image. The output should be a vibrant skillfully made oil painting')
})
