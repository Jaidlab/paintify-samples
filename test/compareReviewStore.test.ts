import {describe, expect, test} from 'bun:test'

import {ReviewStore} from '../compare/ReviewStore.ts'

const storage = () => {
  const data = new Map<string, string>()
  return {getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => {data.set(key, value)}}
}

const entries = [{id: 'fitgirl', candidates: [{id: 'candidate-1'}, {id: 'candidate-2'}]}, {id: 'tay', candidates: [{id: 'candidate-1'}]}]

describe('source review persistence', () => {
  test('keeps the selected alternative and notes through reload and export/import', () => {
    const backend = storage()
    const first = new ReviewStore(backend)
    first.set('fitgirl', {choice: 'candidate', candidateId: 'candidate-2'})
    first.set('fitgirl', {note: 'Prefer this color.'})
    const reloaded = new ReviewStore(backend)
    expect(reloaded.get('fitgirl')).toMatchObject({choice: 'candidate', candidateId: 'candidate-2', note: 'Prefer this color.'})
    const imported = new ReviewStore(storage())
    expect(imported.import(JSON.stringify(reloaded.snapshot()), entries)).toEqual({imported: 1, skipped: 0})
    expect(imported.get('fitgirl')).toEqual(reloaded.get('fitgirl'))
    imported.set('fitgirl', {choice: 'keep'})
    expect(imported.get('fitgirl')?.candidateId).toBeUndefined()
    expect(imported.get('fitgirl')?.note).toBe('Prefer this color.')
  })

  test('isolates a follow-up audit without losing earlier decisions or notes', () => {
    const backend = storage()
    const previous = new ReviewStore(backend)
    previous.set('fitgirl', {choice: 'candidate', candidateId: 'candidate-1', note: 'Already applied.'})
    const before = previous.snapshot()
    const current = new ReviewStore(backend, 'paintify-source-review:2026-12-08:v1')
    expect(current.reviews.size).toBe(0)
    current.set('tay', {choice: 'revisit', note: 'Check the new source.'})
    expect(new ReviewStore(backend).snapshot()).toEqual(before)
    expect(new ReviewStore(backend, 'paintify-source-review:2026-12-08:v1').get('tay')).toEqual(current.get('tay'))
  })

  test('rejects prior-round and undated imports before changing current decisions', () => {
    const book = new ReviewStore(storage(), 'paintify-source-review:2026-12-08:v1')
    book.set('tay', {choice: 'revisit', note: 'Current round.'})
    const before = book.snapshot()
    const prior = {version: 1, auditDate: '2026-12-07', reviews: {
      fitgirl: {choice: 'keep', note: 'Old choice.', updatedAt: '2026-12-07T12:00:00Z'},
    }}
    expect(() => book.import(JSON.stringify(prior), entries, '2026-12-08')).toThrow('different or unspecified audit')
    expect(() => book.import(JSON.stringify({...prior, auditDate: undefined}), entries, '2026-12-08')).toThrow('different or unspecified audit')
    expect(book.snapshot()).toEqual(before)
    expect(book.import(JSON.stringify({...prior, auditDate: '2026-12-08'}), entries, '2026-12-08')).toEqual({imported: 1, skipped: 0})
    expect(book.get('tay')?.note).toBe('Current round.')
  })

  test('rejects an invalid candidate atomically without overwriting existing choices', () => {
    const book = new ReviewStore(storage())
    book.set('fitgirl', {choice: 'keep', note: 'Existing decision.'})
    const before = book.snapshot()
    expect(() => book.import(JSON.stringify({version: 1, reviews: {
      fitgirl: {choice: 'revisit', note: '', updatedAt: '2026-12-08T12:00:00Z'},
      tay: {choice: 'candidate', candidateId: 'missing', note: '', updatedAt: '2026-12-08T12:00:00Z'},
    }}), entries)).toThrow('not in this catalog')
    expect(book.snapshot()).toEqual(before)
  })

  test('retains in-memory choices if browser storage is blocked', () => {
    const book = new ReviewStore({getItem() {throw new Error('Blocked')}, setItem() {throw new Error('Blocked')}})
    book.set('tay', {choice: 'keep'})
    expect(book.persistent).toBe(false)
    expect(book.snapshot().reviews.tay.choice).toBe('keep')
  })

  test('skips removed entries and rejects invalid import records', () => {
    const book = new ReviewStore(storage())
    expect(book.import(JSON.stringify({version: 1, reviews: {removed: {choice: 'keep', note: '', updatedAt: '2026-12-08T12:00:00Z'}}}), entries)).toEqual({imported: 0, skipped: 1})
    expect(() => book.import('{"version":1,"reviews":{"__proto__":{"choice":"keep","note":"","updatedAt":"2026-12-08T12:00:00Z"}}}', entries)).toThrow('invalid entry')
    expect(() => book.import('{"version":2,"reviews":{}}', entries)).toThrow('version 1')
  })
})
