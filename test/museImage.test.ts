import {expect, test} from 'bun:test'
import {museImageFields} from '#src/lib/museImage.ts'

test('uses the maximum reasoning setting and lossless PNG without disabling any tools', () => {
  expect(museImageFields({ratio: '1:1'})).toEqual({
    size: '1000x1000',
    reasoning_strength: 'high',
    output_format: 'png',
  })
})

test('preserves arbitrary source aspect ratios', () => {
  expect(museImageFields({ratio: '4:3', sourceSize: {width: 731, height: 539}}).size).toBe('731x539')
})

test('preserves decimal and extreme ratio overrides', () => {
  expect(museImageFields({ratio: '9:19.5'}).size).toBe('9000x19500')
  expect(museImageFields({ratio: '1:16'}).size).toBe('1000x16000')
})
