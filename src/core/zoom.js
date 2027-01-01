export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 30

// View state for a new zoom that keeps the point (x, y) of the page in place on the canvas.
export function zoomAt({ offsetLeft, offsetTop, scrollX, scrollY, zoom }, x, y, value) {
  const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))
  const shift = (p) => p / next - p / zoom.value
  return {
    scrollX: scrollX + shift(x - offsetLeft),
    scrollY: scrollY + shift(y - offsetTop),
    zoom: { value: next },
  }
}
