import { describe, expect, it } from 'vitest'
import { ALL_FOOTER_LINKS, FOOTER_CAPABILITIES, FOOTER_WORKSPACE, KNOWN_PAGES } from './footerLinks'
import { NAV } from './navigation'

describe('footer links', () => {
  it('every link points at a view that exists in the primary navigation', () => {
    for (const link of ALL_FOOTER_LINKS) {
      expect(KNOWN_PAGES, `${link.label} -> ${link.page}`).toContain(link.page)
    }
  })

  it('workspace links reuse the exact labels of the rail, so the two never disagree', () => {
    for (const link of FOOTER_WORKSPACE) {
      expect(NAV.find((n) => n.id === link.page)?.label).toBe(link.label)
    }
  })

  it('has no empty labels and no duplicate label within a group', () => {
    for (const group of [FOOTER_WORKSPACE, FOOTER_CAPABILITIES]) {
      const labels = group.map((l) => l.label)
      expect(labels.every((l) => l.trim().length > 0)).toBe(true)
      expect(new Set(labels).size).toBe(labels.length)
    }
  })

  it('reaches every view in the rail exactly once, so nothing is unreachable and nothing is listed twice', () => {
    const pages = ALL_FOOTER_LINKS.map((l) => l.page)
    expect(new Set(pages).size).toBe(pages.length)
    expect([...pages].sort()).toEqual([...KNOWN_PAGES].sort())
  })

  it('does not present tracking as live: the tracking capability says it is simulated', () => {
    const tracking = FOOTER_CAPABILITIES.find((l) => l.page === 'tracking')
    expect(tracking?.label).toMatch(/simulated/i)
  })
})
