import { motion } from 'framer-motion'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { PRESET_LABEL, layoutStore, maxSizes, useLayout, PRESETS, type PresetId } from '../../state/layout'
import { usePlanner, type PageId } from '../../state/PlannerContext'
import { AnalyticsPage } from '../../pages/AnalyticsPage'
import { DeliveriesPage } from '../../pages/DeliveriesPage'
import { FleetPage } from '../../pages/FleetPage'
import { SettingsPage } from '../../pages/SettingsPage'
import { AnalyticsExplorer, DispatchExplorer, FleetExplorer, LabExplorer, RoutesExplorer, SettingsExplorer } from '../explorer/Explorers'
import { DispatchInspector, LabInspector, LimitationsPanel } from '../inspector/Inspectors'
import { RouteMap } from '../map/RouteMap'
import { PlanningPanel } from '../planner/PlanningPanel'
import { PlanInspector } from '../results/ResultsPanel'
import { Timeline } from '../timeline/Timeline'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { SampleBadge } from '../ui/DatasetNotice'
import { Icon } from '../ui/Icon'
import { Segmented } from '../ui/Segmented'
import { LabView } from '../views/LabView'
import { CrisisBuilder } from '../crisis/CrisisBuilder'
import { CrisisInspector } from '../crisis/CrisisInspector'
import { CrisisView } from '../crisis/CrisisView'
import { TrackingInspector, TrackingExplorer } from '../tracking/TrackingPanels'
import { TrackingView } from '../tracking/TrackingView'
import { WhatIfExplorer, WhatIfInspector } from '../whatif/WhatIfParts'
import { WhatIfView } from '../whatif/WhatIfView'
import { LogoMark } from './logo'
import { Resizer } from './Resizer'
import { NAV, navItem } from './navigation'

// ---------------------------------------------------------------------------
// What each view puts in each docked region
// ---------------------------------------------------------------------------

const EXPLORER_TITLE: Record<PageId, string> = {
  map: 'Planner',
  dispatch: 'Vehicles',
  routes: 'Routes',
  tracking: 'Vehicles',
  crisis: 'Scenario',
  whatif: 'Scenarios',
  lab: 'Engine stages',
  fleet: 'Vehicles',
  deliveries: 'Planner',
  analytics: 'Dataset and export',
  settings: 'Sections',
}
const INSPECTOR_TITLE: Record<PageId, string> = {
  map: 'Plan inspector',
  dispatch: 'Assignment inspector',
  routes: 'Route inspector',
  tracking: 'Vehicle detail',
  crisis: 'Why it changed',
  whatif: 'Insights',
  lab: 'Lab inspector',
  fleet: 'Vehicle inspector',
  deliveries: 'Assignment inspector',
  analytics: 'Plan inspector',
  settings: 'Limitations',
}

function ExplorerContent({ page }: { page: PageId }) {
  switch (page) {
    case 'dispatch':
      return <DispatchExplorer />
    case 'routes':
      return <RoutesExplorer />
    case 'tracking':
      return <TrackingExplorer />
    case 'crisis':
      return <CrisisBuilder />
    case 'whatif':
      return <WhatIfExplorer />
    case 'lab':
      return <LabExplorer />
    case 'fleet':
      return <FleetExplorer />
    case 'analytics':
      return <AnalyticsExplorer />
    case 'settings':
      return <SettingsExplorer />
    default:
      return <PlanningPanel />
  }
}

function InspectorContent({ page }: { page: PageId }) {
  switch (page) {
    case 'dispatch':
    case 'deliveries':
      return <DispatchInspector />
    case 'tracking':
      return <TrackingInspector />
    case 'crisis':
      return <CrisisInspector />
    case 'whatif':
      return <WhatIfInspector />
    case 'lab':
      return <LabInspector />
    case 'settings':
      return <LimitationsPanel />
    default:
      return <PlanInspector />
  }
}

function CenterContent({ page }: { page: PageId }) {
  switch (page) {
    case 'tracking':
      return <TrackingView />
    case 'crisis':
      return <CrisisView />
    case 'whatif':
      return <WhatIfView />
    case 'lab':
      return <LabView />
    case 'fleet':
      return <FleetPage />
    case 'deliveries':
      return <DeliveriesPage />
    case 'analytics':
      return <AnalyticsPage />
    case 'settings':
      return <SettingsPage />
    default:
      // Same element for Map, Dispatch and Routes, so the map keeps its zoom and pan when switching between them.
      return <RouteMap />
  }
}

// ---------------------------------------------------------------------------
// Primary navigation rail
// ---------------------------------------------------------------------------

function Rail() {
  const p = usePlanner()
  const button = (id: PageId) => {
    const item = navItem(id)
    const active = p.page === id
    return (
      <button
        key={id}
        onClick={() => p.setPage(id)}
        aria-current={active ? 'page' : undefined}
        aria-label={item.label}
        className="group relative flex h-11 w-11 items-center justify-center rounded-md text-white/70 outline-offset-0 transition-colors hover:text-white focus-visible:outline-lav active:scale-95"
      >
        {active && (
          <motion.span layoutId="rail-active" className="absolute inset-0 rounded-md bg-white/10" transition={{ type: 'spring', stiffness: 520, damping: 40 }}>
            <span className="absolute -left-[7px] top-2.5 h-6 w-[3px] rounded-r bg-lav" />
          </motion.span>
        )}
        <Icon name={item.icon} size={20} className={`relative ${active ? 'text-lav' : ''}`} />
        <span
          role="tooltip"
          className="pointer-events-none absolute left-full top-1/2 z-30 ml-3 -translate-y-1/2 whitespace-nowrap rounded bg-plum px-2 py-1 text-[12px] font-semibold text-white opacity-0 shadow-float ring-1 ring-white/15 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          {item.label}
        </span>
      </button>
    )
  }
  return (
    <nav aria-label="Primary" className="flex w-14 shrink-0 flex-col items-center gap-1 bg-plum py-2.5">
      <div className="mb-3 mt-0.5" title="Orbit">
        <LogoMark size={30} />
      </div>
      {NAV.filter((n) => n.id !== 'settings').map((n) => button(n.id))}
      <div className="mt-auto">{button('settings')}</div>
    </nav>
  )
}

function MobileNav() {
  const p = usePlanner()
  return (
    <nav aria-label="Primary" className="flex shrink-0 gap-1 overflow-x-auto bg-plum px-2 py-1.5">
      {NAV.map((n) => {
        const active = p.page === n.id
        return (
          <button
            key={n.id}
            onClick={() => p.setPage(n.id)}
            aria-current={active ? 'page' : undefined}
            className={`flex h-9 shrink-0 items-center gap-1.5 rounded px-2.5 text-[12.5px] font-semibold transition-colors ${active ? 'bg-white/15 text-lav' : 'text-white/75 hover:text-white'}`}
          >
            <Icon name={n.icon} size={16} />
            {n.label}
          </button>
        )
      })}
    </nav>
  )
}

// ---------------------------------------------------------------------------
// Top bar: view title, plan status, layout presets, panel toggles, run
// ---------------------------------------------------------------------------

function ToggleButton({ label, pressed, onClick, icon }: { label: string; pressed: boolean; onClick: () => void; icon: 'panel-left' | 'panel-right' | 'panel-bottom' }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      className={`flex h-8 w-8 items-center justify-center rounded border transition-colors active:scale-95 ${
        pressed ? 'border-cobalt-dark/30 bg-lav-soft text-cobalt-dark' : 'border-transparent text-ink-mute hover:bg-steel-100 hover:text-ink'
      }`}
    >
      <Icon name={icon} size={16} />
    </button>
  )
}

function TopBar({ desktop }: { desktop: boolean }) {
  const p = usePlanner()
  const layout = useLayout()
  const item = navItem(p.page)
  const open = p.deliveries.filter((d) => !d.completed)
  return (
    <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-steel-200 bg-white px-3 py-1.5 sm:px-4">
      <div className="min-w-0">
        <h1 className="truncate text-[14px] font-bold leading-tight text-ink">{item.label}</h1>
        <p className="hidden truncate text-[12px] leading-tight text-ink-mute md:block">{item.blurb}</p>
      </div>
      <SampleBadge />
      {p.result ? (
        <span className="hidden sm:inline-flex">
          <Chip tone="ready">Plan matches inputs</Chip>
        </span>
      ) : (
        <span className="hidden sm:inline-flex">
          <Chip tone="active">{p.error ? 'Last run rejected' : 'No plan for current inputs'}</Chip>
        </span>
      )}

      <div className="ml-auto flex items-center gap-2">
        {desktop && (
          <>
            <Segmented
              ariaLabel="Workspace layout preset"
              size="sm"
              value={layout.preset}
              onChange={(v) => v !== 'custom' && layoutStore.applyPreset(v)}
              options={(Object.keys(PRESETS) as PresetId[]).map((id) => ({ value: id, label: PRESET_LABEL[id] }))}
            />
            <div className="flex items-center" role="group" aria-label="Panels">
              <ToggleButton label={layout.explorerOpen ? 'Collapse explorer' : 'Expand explorer'} pressed={layout.explorerOpen} icon="panel-left" onClick={() => layoutStore.patch({ explorerOpen: !layout.explorerOpen })} />
              <ToggleButton label={layout.inspectorOpen ? 'Collapse inspector' : 'Expand inspector'} pressed={layout.inspectorOpen} icon="panel-right" onClick={() => layoutStore.patch({ inspectorOpen: !layout.inspectorOpen })} />
              <ToggleButton label={layout.timelineOpen ? 'Collapse timeline' : 'Expand timeline'} pressed={layout.timelineOpen} icon="panel-bottom" onClick={() => layoutStore.patch({ timelineOpen: !layout.timelineOpen })} />
              <button
                onClick={() => layoutStore.reset()}
                aria-label="Reset layout"
                title="Reset layout"
                className="flex h-8 w-8 items-center justify-center rounded text-ink-mute transition-colors hover:bg-steel-100 hover:text-ink active:scale-95"
              >
                <Icon name="reset" size={15} />
              </button>
            </div>
          </>
        )}
        <Button
          variant="primary"
          size="md"
          onClick={p.runOptimization}
          disabled={open.length === 0 || p.isOptimizing}
          icon={p.isOptimizing ? <Icon name="loader" size={14} className="orbit-spin" /> : <Icon name="play" size={13} />}
        >
          {p.isOptimizing ? 'Running' : 'Run optimization'}
        </Button>
      </div>
    </header>
  )
}

// ---------------------------------------------------------------------------
// A docked region: header with title and collapse button, then content
// ---------------------------------------------------------------------------

function PanelFrame({ title, onCollapse, collapseLabel, children }: { title: string; onCollapse?: () => void; collapseLabel: string; children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-steel-200 pl-4 pr-1.5">
        <h2 className="truncate text-[12.5px] font-bold uppercase tracking-[0.06em] text-ink-soft">{title}</h2>
        {onCollapse && (
          <button onClick={onCollapse} aria-label={collapseLabel} title={collapseLabel} className="flex h-7 w-7 items-center justify-center rounded text-ink-mute hover:bg-steel-100 hover:text-ink">
            <Icon name="x" size={15} />
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  )
}

/** Keeps a closed panel out of the tab order and the accessibility tree, after its slide-out finishes. */
const hiddenStyle = (open: boolean) => ({ visibility: open ? 'visible' : 'hidden', transition: `visibility 0s linear ${open ? '0s' : '0.2s'}` }) as const

// ---------------------------------------------------------------------------
// Desktop: rail | explorer | map workspace | inspector, timeline underneath
// ---------------------------------------------------------------------------

function DesktopWorkspace() {
  const p = usePlanner()
  const layout = useLayout()
  const areaRef = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ w: 1200, h: 700 })
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const el = areaRef.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect
      setArea({ w: Math.round(r.width), h: Math.round(r.height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Panels are docked, never overlaid: when the window shrinks they shrink with it.
  useEffect(() => {
    layoutStore.fitToArea(area.w, area.h)
  }, [area, layout])

  const max = maxSizes(layout, area.w, area.h)

  return (
    <div className="flex h-full min-w-0">
      <Rail />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar desktop />
        <div ref={areaRef} className={`flex min-h-0 flex-1 flex-col ${dragging ? 'orbit-dragging select-none' : ''}`}>
          <div className="flex min-h-0 flex-1">
            {/* Explorer */}
            <div className="orbit-panel shrink-0 overflow-hidden bg-white" style={{ width: layout.explorerOpen ? layout.explorerW : 0, ...hiddenStyle(layout.explorerOpen) }} aria-hidden={!layout.explorerOpen}>
              <div style={{ width: layout.explorerW }} className="h-full">
                <PanelFrame title={EXPLORER_TITLE[p.page]} collapseLabel="Collapse explorer" onCollapse={() => layoutStore.patch({ explorerOpen: false })}>
                  <ExplorerContent page={p.page} />
                </PanelFrame>
              </div>
            </div>
            {layout.explorerOpen && (
              <Resizer
                orientation="vertical"
                label="Resize explorer"
                value={layout.explorerW}
                min={220}
                max={max.explorerW}
                onChange={(w) => layoutStore.patch({ explorerW: w })}
                onDragChange={setDragging}
                onReset={() => layoutStore.patch({ explorerW: PRESETS.dispatch.explorerW })}
              />
            )}

            {/* Map workspace */}
            <main id="orbit-main" tabIndex={-1} className="relative min-w-0 flex-1 bg-paper outline-none" aria-label="Workspace">
              <CenterContent page={p.page} />
            </main>

            {layout.inspectorOpen && (
              <Resizer
                orientation="vertical"
                label="Resize inspector"
                invert
                value={layout.inspectorW}
                min={280}
                max={max.inspectorW}
                onChange={(w) => layoutStore.patch({ inspectorW: w })}
                onDragChange={setDragging}
                onReset={() => layoutStore.patch({ inspectorW: PRESETS.dispatch.inspectorW })}
              />
            )}
            {/* Inspector */}
            <div className="orbit-panel shrink-0 overflow-hidden bg-white" style={{ width: layout.inspectorOpen ? layout.inspectorW : 0, ...hiddenStyle(layout.inspectorOpen) }} aria-hidden={!layout.inspectorOpen}>
              <div style={{ width: layout.inspectorW }} className="h-full">
                <PanelFrame title={INSPECTOR_TITLE[p.page]} collapseLabel="Collapse inspector" onCollapse={() => layoutStore.patch({ inspectorOpen: false })}>
                  <InspectorContent page={p.page} />
                </PanelFrame>
              </div>
            </div>
          </div>

          {layout.timelineOpen && (
            <Resizer
              orientation="horizontal"
              label="Resize timeline"
              invert
              value={layout.timelineH}
              min={120}
              max={max.timelineH}
              onChange={(h) => layoutStore.patch({ timelineH: h })}
              onDragChange={setDragging}
              onReset={() => layoutStore.patch({ timelineH: PRESETS.dispatch.timelineH })}
            />
          )}
          {/* Timeline */}
          <div className="orbit-panel shrink-0 overflow-hidden bg-white" style={{ height: layout.timelineOpen ? layout.timelineH : 0, ...hiddenStyle(layout.timelineOpen) }} aria-hidden={!layout.timelineOpen}>
            <div style={{ height: layout.timelineH }} className="flex flex-col">
              <div className="flex h-9 shrink-0 items-center justify-between border-b border-steel-200 pl-4 pr-1.5">
                <h2 className="text-[12.5px] font-bold uppercase tracking-[0.06em] text-ink-soft">Optimization timeline</h2>
                <button onClick={() => layoutStore.patch({ timelineOpen: false })} aria-label="Collapse timeline" title="Collapse timeline" className="flex h-7 w-7 items-center justify-center rounded text-ink-mute hover:bg-steel-100 hover:text-ink">
                  <Icon name="x" size={15} />
                </button>
              </div>
              <div className="min-h-0 flex-1">
                <Timeline />
              </div>
            </div>
          </div>
          {!layout.timelineOpen && (
            <button
              onClick={() => layoutStore.patch({ timelineOpen: true })}
              className="flex h-8 shrink-0 items-center gap-2 border-t border-steel-200 bg-white px-4 text-left text-[12.5px] font-semibold text-ink-soft hover:bg-steel-50"
              aria-label="Expand optimization timeline"
            >
              <Icon name="chevron-up" size={14} /> Optimization timeline
              <span className="font-normal text-ink-mute">{p.result ? `${p.result.events.length} recorded events` : 'no run yet'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Small screens: one region at a time, chosen with tabs. No cramped panels.
// ---------------------------------------------------------------------------

type MobileTab = 'view' | 'explorer' | 'inspector' | 'timeline'

function MobileWorkspace() {
  const p = usePlanner()
  const [tab, setTab] = useState<MobileTab>('view')
  return (
    <div className="flex h-full min-w-0 flex-col overflow-x-hidden">
      <MobileNav />
      <TopBar desktop={false} />
      <div className="shrink-0 border-b border-steel-200 bg-white px-3 py-1.5">
        <Segmented
          ariaLabel="Workspace region"
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'view', label: 'View' },
            { value: 'explorer', label: 'Explorer' },
            { value: 'inspector', label: 'Inspector' },
            { value: 'timeline', label: 'Timeline' },
          ]}
        />
      </div>
      <div className="relative min-h-0 flex-1 bg-white">
        {tab === 'view' && <div id="orbit-main" tabIndex={-1} className="h-full bg-paper outline-none"><CenterContent page={p.page} /></div>}
        {tab === 'explorer' && (
          <div className="h-full overflow-y-auto">
            <ExplorerContent page={p.page} />
          </div>
        )}
        {tab === 'inspector' && (
          <div className="h-full overflow-y-auto">
            <InspectorContent page={p.page} />
          </div>
        )}
        {tab === 'timeline' && <Timeline />}
      </div>
    </div>
  )
}

export function Workspace() {
  const desktop = useMediaQuery('(min-width: 1024px)')
  return <div className="h-full min-w-0 overflow-hidden">{desktop ? <DesktopWorkspace /> : <MobileWorkspace />}</div>
}
