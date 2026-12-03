import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { prefersReducedMotion } from '../../hooks/usePrefersReducedMotion'
import { MAP_SIZE } from '../../data/cityNetwork'

// ---------------------------------------------------------------------------
// Zoom and pan for the SVG map.
//
// The view is stored as "centre point + scale", where scale = map units per
// screen pixel. The SVG viewBox is derived from it, which means the map always
// fills its container and pointer maths stays simple:
//
//   mapX = centreX + (pixelX - containerWidth / 2) * scale
// ---------------------------------------------------------------------------

export interface View {
  cx: number
  cy: number
  scale: number
}

export interface Bounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

const MIN_SCALE = 0.2
const MAX_SCALE = 2.6

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

export function useViewport(containerRef: RefObject<HTMLDivElement>) {
  const [size, setSize] = useState({ w: 900, h: 640 })
  const [view, setViewState] = useState<View>({ cx: MAP_SIZE.width / 2, cy: MAP_SIZE.height / 2, scale: 1.2 })
  const [dragging, setDragging] = useState(false)

  const viewRef = useRef(view)
  const sizeRef = useRef(size)
  const tween = useRef(0)
  const dragMoved = useRef(false)
  const measured = useRef(false)

  const setView = useCallback((v: View) => {
    viewRef.current = v
    setViewState(v)
  }, [])

  const animateTo = useCallback(
    (target: View, duration = 560) => {
      cancelAnimationFrame(tween.current)
      if (prefersReducedMotion() || duration === 0) {
        setView(target)
        return
      }
      const from = viewRef.current
      const start = performance.now()
      const step = (now: number) => {
        const t = clamp((now - start) / duration, 0, 1)
        const e = easeInOut(t)
        setView({
          cx: from.cx + (target.cx - from.cx) * e,
          cy: from.cy + (target.cy - from.cy) * e,
          // Interpolate scale in log space so zooming feels even.
          scale: Math.exp(Math.log(from.scale) + (Math.log(target.scale) - Math.log(from.scale)) * e),
        })
        if (t < 1) tween.current = requestAnimationFrame(step)
      }
      tween.current = requestAnimationFrame(step)
    },
    [setView],
  )

  const viewForBounds = useCallback((b: Bounds, padding = 56): View => {
    const { w, h } = sizeRef.current
    const bw = Math.max(40, b.maxX - b.minX)
    const bh = Math.max(40, b.maxY - b.minY)
    const scale = clamp(Math.max(bw / Math.max(60, w - padding * 2), bh / Math.max(60, h - padding * 2)), MIN_SCALE, MAX_SCALE)
    return { cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, scale }
  }, [])

  const fitBounds = useCallback(
    (b: Bounds, padding = 56, animate = true) => animateTo(viewForBounds(b, padding), animate ? 560 : 0),
    [animateTo, viewForBounds],
  )

  const reset = useCallback(
    (animate = true) =>
      fitBounds({ minX: 0, minY: 20, maxX: MAP_SIZE.width, maxY: MAP_SIZE.height - 20 }, 24, animate),
    [fitBounds],
  )

  // Track the container size; fit the whole city the first time it has a real size.
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const rect = el.getBoundingClientRect()
      if (rect.width < 10 || rect.height < 10) return
      const next = { w: rect.width, h: rect.height }
      sizeRef.current = next
      setSize(next)
      if (!measured.current) {
        measured.current = true
        setView(viewForBounds({ minX: 0, minY: 20, maxX: MAP_SIZE.width, maxY: MAP_SIZE.height - 20 }, 24))
      }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [containerRef, setView, viewForBounds])

  /** Zoom by `factor` keeping the point under (px, py) fixed. Pixels are container-relative. */
  const zoomAt = useCallback(
    (factor: number, px?: number, py?: number, animate = false) => {
      const v = viewRef.current
      const { w, h } = sizeRef.current
      const x = px ?? w / 2
      const y = py ?? h / 2
      const scale = clamp(v.scale / factor, MIN_SCALE, MAX_SCALE)
      const mapX = v.cx + (x - w / 2) * v.scale
      const mapY = v.cy + (y - h / 2) * v.scale
      const next = { cx: mapX - (x - w / 2) * scale, cy: mapY - (y - h / 2) * scale, scale }
      if (animate) animateTo(next, 260)
      else {
        cancelAnimationFrame(tween.current)
        setView(next)
      }
    },
    [animateTo, setView],
  )

  /** Centre on a map point if it is not comfortably in view. */
  const revealPoint = useCallback(
    (x: number, y: number) => {
      const v = viewRef.current
      const { w, h } = sizeRef.current
      const halfW = (w * v.scale) / 2
      const halfH = (h * v.scale) / 2
      const inside = Math.abs(x - v.cx) < halfW * 0.7 && Math.abs(y - v.cy) < halfH * 0.7
      if (!inside) animateTo({ ...v, cx: x, cy: y }, 450)
    },
    [animateTo],
  )

  // Wheel zoom needs a non-passive listener so the page does not scroll underneath.
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [containerRef, zoomAt])

  const onPointerDown = useCallback(
    (e: ReactPointerEvent) => {
      if (e.button !== 0) return
      cancelAnimationFrame(tween.current)
      const start = { x: e.clientX, y: e.clientY, view: viewRef.current }
      let moved = false
      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - start.x
        const dy = ev.clientY - start.y
        if (!moved && Math.hypot(dx, dy) > 4) {
          moved = true
          dragMoved.current = true
          setDragging(true)
        }
        if (moved) {
          setView({ ...start.view, cx: start.view.cx - dx * start.view.scale, cy: start.view.cy - dy * start.view.scale })
        }
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        setDragging(false)
        // Let the click that ends a drag pass before clicks are accepted again.
        setTimeout(() => (dragMoved.current = false), 0)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    },
    [setView],
  )

  useEffect(() => () => cancelAnimationFrame(tween.current), [])

  const w = size.w * view.scale
  const h = size.h * view.scale
  const viewBox = `${(view.cx - w / 2).toFixed(2)} ${(view.cy - h / 2).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}`

  return { view, size, viewBox, dragging, dragMoved, fitBounds, reset, zoomAt, revealPoint, onPointerDown }
}
