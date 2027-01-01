import { describe, it, expect } from 'vitest'
import { zoomAt, MIN_ZOOM, MAX_ZOOM } from '../src/core/zoom.js'

const view = { offsetLeft: 100, offsetTop: 50, scrollX: 10, scrollY: -20, zoom: { value: 0.5 } }
const scenePoint = (s, x, y) => [(x - s.offsetLeft) / s.zoom.value - s.scrollX, (y - s.offsetTop) / s.zoom.value - s.scrollY]

describe('zoomAt', () => {
  it('keeps the scene point under the fingers in place', () => {
    const next = zoomAt(view, 300, 250, 1.25)
    const [x, y] = scenePoint({ ...view, ...next }, 300, 250)
    const [x0, y0] = scenePoint(view, 300, 250)
    expect(next.zoom.value).toBe(1.25)
    expect(x).toBeCloseTo(x0)
    expect(y).toBeCloseTo(y0)
  })

  it('stays within the canvas zoom limits', () => {
    expect(zoomAt(view, 0, 0, 0.001).zoom.value).toBe(MIN_ZOOM)
    expect(zoomAt(view, 0, 0, 500).zoom.value).toBe(MAX_ZOOM)
  })
})
