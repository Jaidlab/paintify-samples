import {expect, test} from 'bun:test'

const {default: paintifySamples} = await import('#src/main.ts')

test('should run', () => {
  const result = paintifySamples()
  expect(result).toBe('paintify-samples') // TODO Test actual functionality
})
