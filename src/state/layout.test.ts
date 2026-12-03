import { describe, expect, it } from 'vitest'
import { DEFAULT_LAYOUT, LIMITS, MIN_CENTER_W, PRESETS, clamp, fitToViewport, maxSizes, sanitizeLayout, type LayoutState } from './layout'
import { DEFAULT_SETTINGS, parseSettings } from './settings'

describe('layout sanitizing', () => {
  it('falls back to the default for missing or junk input', () => {
    expect(sanitizeLayout(null)).toEqual(DEFAULT_LAYOUT)
    expect(sanitizeLayout('nope')).toEqual(DEFAULT_LAYOUT)
    expect(sanitizeLayout(42)).toEqual(DEFAULT_LAYOUT)
  })

  it('clamps sizes into their limits and ignores non-numbers', () => {
    const l = sanitizeLayout({ explorerW: 9999, inspectorW: -5, timelineH: 'tall', explorerOpen: 'yes' })
    expect(l.explorerW).toBe(LIMITS.explorerW[1])
    expect(l.inspectorW).toBe(LIMITS.inspectorW[0])
    expect(l.timelineH).toBe(DEFAULT_LAYOUT.timelineH)
    expect(l.explorerOpen).toBe(DEFAULT_LAYOUT.explorerOpen)
  })

  it('rejects NaN and Infinity sizes', () => {
    expect(sanitizeLayout({ explorerW: NaN }).explorerW).toBe(DEFAULT_LAYOUT.explorerW)
    expect(sanitizeLayout({ explorerW: Infinity }).explorerW).toBe(DEFAULT_LAYOUT.explorerW)
  })

  it('keeps a valid stored layout unchanged', () => {
    const stored: LayoutState = { preset: 'custom', explorerOpen: false, inspectorOpen: true, timelineOpen: true, explorerW: 300, inspectorW: 420, timelineH: 250 }
    expect(sanitizeLayout(stored)).toEqual(stored)
  })

  it('clamp rounds to whole pixels', () => {
    expect(clamp(300.6, LIMITS.explorerW)).toBe(301)
  })
})

describe('presets', () => {
  it('defines Explore, Dispatch and Optimize with the intended panels', () => {
    expect(PRESETS.explore.inspectorOpen).toBe(false)
    expect(PRESETS.explore.timelineOpen).toBe(false)
    expect(PRESETS.dispatch.explorerOpen && PRESETS.dispatch.inspectorOpen).toBe(true)
    expect(PRESETS.optimize.timelineOpen).toBe(true)
    expect(PRESETS.optimize.timelineH).toBeGreaterThan(PRESETS.dispatch.timelineH)
  })

  it('every preset stays inside the size limits', () => {
    for (const p of Object.values(PRESETS)) {
      expect(p.explorerW).toBeGreaterThanOrEqual(LIMITS.explorerW[0])
      expect(p.explorerW).toBeLessThanOrEqual(LIMITS.explorerW[1])
      expect(p.inspectorW).toBeGreaterThanOrEqual(LIMITS.inspectorW[0])
      expect(p.inspectorW).toBeLessThanOrEqual(LIMITS.inspectorW[1])
      expect(p.timelineH).toBeGreaterThanOrEqual(LIMITS.timelineH[0])
      expect(p.timelineH).toBeLessThanOrEqual(LIMITS.timelineH[1])
    }
  })
})

describe('docking without overlap', () => {
  it('leaves the map at least its minimum width when both side panels are open', () => {
    const l: LayoutState = { ...DEFAULT_LAYOUT, explorerOpen: true, inspectorOpen: true, explorerW: 480, inspectorW: 560 }
    const fitted = fitToViewport(l, 1100, 800)
    expect(fitted.explorerW + fitted.inspectorW + MIN_CENTER_W + 2).toBeLessThanOrEqual(1100)
  })

  it('does not change a layout that already fits', () => {
    expect(fitToViewport(DEFAULT_LAYOUT, 1600, 900)).toBe(DEFAULT_LAYOUT)
  })

  it('never shrinks a panel below its minimum, even in a tiny window', () => {
    const fitted = fitToViewport({ ...DEFAULT_LAYOUT, explorerW: 400, inspectorW: 500 }, 700, 500)
    expect(fitted.explorerW).toBeGreaterThanOrEqual(LIMITS.explorerW[0])
    expect(fitted.inspectorW).toBeGreaterThanOrEqual(LIMITS.inspectorW[0])
  })

  it('caps the timeline so the map keeps some height', () => {
    expect(fitToViewport({ ...DEFAULT_LAYOUT, timelineH: 540 }, 1600, 500).timelineH).toBeLessThan(540)
  })

  it('offers each panel only the room the other panel leaves', () => {
    const max = maxSizes({ ...DEFAULT_LAYOUT, inspectorOpen: true, inspectorW: 400 }, 1200, 800)
    expect(max.explorerW).toBe(Math.min(LIMITS.explorerW[1], 1200 - MIN_CENTER_W - 2 - 400))
    const closed = maxSizes({ ...DEFAULT_LAYOUT, inspectorOpen: false }, 1200, 800)
    expect(closed.explorerW).toBe(LIMITS.explorerW[1])
  })
})

describe('settings parsing', () => {
  it('uses defaults for missing or corrupt data', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('{not json')).toEqual(DEFAULT_SETTINGS)
  })

  it('accepts valid values and rejects invalid ones', () => {
    expect(parseSettings('{"motion":"reduced","intro":"never","replaySpeed":4}')).toEqual({ motion: 'reduced', intro: 'never', replaySpeed: 4 })
    expect(parseSettings('{"motion":"wild","intro":"x","replaySpeed":9}')).toEqual(DEFAULT_SETTINGS)
  })
})

describe('layout store', () => {
  it('fitToArea never undoes a change made after the caller last looked at the layout', async () => {
    const { layoutStore } = await import('./layout')
    layoutStore.reset()
    const staleView = layoutStore.get() // what an old render would have captured
    layoutStore.applyPreset('explore') // the person clicks a preset
    layoutStore.fitToArea(1600, 900) // an in-flight resize fit runs afterwards
    expect(layoutStore.get().preset).toBe('explore')
    expect(layoutStore.get().inspectorOpen).toBe(false)
    expect(staleView.preset).toBe('dispatch')
  })

  it('marks the layout custom after a manual change and restores defaults on reset', async () => {
    const { layoutStore, DEFAULT_LAYOUT } = await import('./layout')
    layoutStore.patch({ explorerOpen: false })
    expect(layoutStore.get().preset).toBe('custom')
    layoutStore.reset()
    expect(layoutStore.get()).toEqual(DEFAULT_LAYOUT)
  })

  it('shrinks panels for a small area but keeps the preset', async () => {
    const { layoutStore, MIN_CENTER_W } = await import('./layout')
    layoutStore.applyPreset('dispatch')
    layoutStore.fitToArea(900, 700)
    const l = layoutStore.get()
    expect(l.preset).toBe('dispatch')
    expect(l.explorerW + l.inspectorW + MIN_CENTER_W + 2).toBeLessThanOrEqual(900)
  })

  it('always fits at the narrowest desktop area (1024px window minus the 56px rail)', () => {
    const narrowestDesktopArea = 1024 - 56
    const minimumNeeded = LIMITS.explorerW[0] + LIMITS.inspectorW[0] + MIN_CENTER_W + 2
    expect(minimumNeeded).toBeLessThanOrEqual(narrowestDesktopArea)
  })
})
