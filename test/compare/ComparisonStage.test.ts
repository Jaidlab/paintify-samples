import {describe, expect, test} from 'bun:test'
import {fitComparisonScale, getComparisonTransform, getComparisonZoomCenter} from '../../compare/geometry.ts'

describe('comparison image geometry', () => {
  test('fits differing aspect ratios without stretching either image', () => {
    const viewport = {width: 600, height: 400}
    const landscape = {width: 1200, height: 600}
    const portrait = {width: 800, height: 1200}
    const wide = getComparisonTransform(landscape, viewport, fitComparisonScale(landscape, viewport))
    const tall = getComparisonTransform(portrait, viewport, fitComparisonScale(portrait, viewport))
    expect(wide.width).toBe(600)
    expect(wide.height).toBe(300)
    expect(wide.x).toBe(0)
    expect(wide.y).toBe(50)
    expect(tall.width).toBeCloseTo(266.6667, 3)
    expect(tall.height).toBe(400)
    expect(tall.x).toBeCloseTo(166.6667, 3)
    expect(tall.y).toBe(0)
    expect(wide.width / wide.height).toBe(landscape.width / landscape.height)
    expect(tall.width / tall.height).toBeCloseTo(portrait.width / portrait.height)
  })

  test('actual size maps one source pixel to one CSS pixel', () => {
    const image = {width: 2000, height: 1000}
    const actual = getComparisonTransform(image, {width: 600, height: 400}, 1)
    expect(actual.width).toBe(image.width)
    expect(actual.height).toBe(image.height)
    expect(actual.x).toBe(-700)
    expect(actual.y).toBe(-300)
  })

  test('bounds large images at the edges but keeps undersized axes centered', () => {
    const viewport = {width: 600, height: 400}
    const image = {width: 1200, height: 200}
    const start = getComparisonTransform(image, viewport, 1, {x: -10, y: -10})
    const end = getComparisonTransform(image, viewport, 1, {x: 10, y: 10})
    expect(start.x).toBe(0)
    expect(end.x + end.width).toBe(viewport.width)
    expect(start.y).toBe(100)
    expect(end.y).toBe(100)
    expect(start.center.y).toBe(0.5)
    expect(end.center.y).toBe(0.5)
  })

  test('keeps the same source point under a cursor when zooming in', () => {
    const image = {width: 1200, height: 900}
    const viewport = {width: 600, height: 450}
    const cursor = {x: 450, y: 150}
    const before = getComparisonTransform(image, viewport, 0.5)
    const sourcePoint = {
      x: (cursor.x - before.x) / before.scale,
      y: (cursor.y - before.y) / before.scale,
    }
    const center = getComparisonZoomCenter(before, viewport, cursor, 1)
    const after = getComparisonTransform(image, viewport, 1, center)
    expect(after.x + sourcePoint.x * after.scale).toBeCloseTo(cursor.x)
    expect(after.y + sourcePoint.y * after.scale).toBeCloseTo(cursor.y)
  })

  test('synchronizes proportional fit zoom across different source resolutions', () => {
    const viewport = {width: 600, height: 450}
    const current = {width: 1200, height: 900}
    const suggested = {width: 3600, height: 2700}
    const center = {x: 0.65, y: 0.4}
    const currentView = getComparisonTransform(current, viewport, fitComparisonScale(current, viewport) * 2, center)
    const suggestedView = getComparisonTransform(suggested, viewport, fitComparisonScale(suggested, viewport) * 2, center)
    expect(currentView.width).toBe(suggestedView.width)
    expect(currentView.height).toBe(suggestedView.height)
    expect(currentView.x).toBe(suggestedView.x)
    expect(currentView.y).toBe(suggestedView.y)
    // Switching to 100% should intentionally expose three times as many image pixels.
    const suggestedActual = getComparisonTransform(suggested, viewport, 1, center)
    const currentActual = getComparisonTransform(current, viewport, 1, center)
    expect(suggestedActual.width).toBe(currentActual.width * 3)
  })
})
