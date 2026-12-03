import type { PageId } from '../../state/PlannerContext'
import { NAV, navItem } from './navigation'

// ---------------------------------------------------------------------------
// Footer links. Orbit is a single-page workspace with no URL router, so every
// link is an in-app view (a PageId from the same NAV the rail uses). There are
// no external links because none exist to point at, and no placeholder "#" links.
// ---------------------------------------------------------------------------

export interface FooterLink {
  page: PageId
  label: string
}

const view = (page: PageId): FooterLink => ({ page, label: navItem(page).label })

/**
 * The views that hold your plan and data, with the exact labels of the rail. The other rail views are
 * reached through the capability links below, so together the two groups cover every view once.
 */
export const FOOTER_WORKSPACE: FooterLink[] = (['map', 'fleet', 'deliveries', 'analytics', 'settings'] as PageId[]).map(view)

/** What Orbit does, each pointing at the view where it actually happens. Labels say "simulated" where it is. */
export const FOOTER_CAPABILITIES: FooterLink[] = [
  { page: 'lab', label: 'Route optimization' },
  { page: 'dispatch', label: 'Capacity-aware dispatch' },
  { page: 'tracking', label: 'Fleet tracking (simulated)' },
  { page: 'crisis', label: 'Disruption response' },
  { page: 'whatif', label: 'Scenario planning' },
  { page: 'routes', label: 'ETA and deadline risk' },
]

export const ALL_FOOTER_LINKS: FooterLink[] = [...FOOTER_WORKSPACE, ...FOOTER_CAPABILITIES]

/** Every view the rail offers. Used by tests to prove each footer link has a real destination. */
export const KNOWN_PAGES: PageId[] = NAV.map((n) => n.id)
