import { useId } from 'react'
import { engineStatus, telemetryStatusLine, type StatusLine, type StatusTone } from '../../domain/opsSummary'
import { usePlanner, type PageId } from '../../state/PlannerContext'
import { useMotionAllowed } from '../../state/settings'
import { useTelemetryService } from '../../state/trackingStore'
import { FOOTER_CAPABILITIES, FOOTER_WORKSPACE, type FooterLink } from './footerLinks'
import { LogoMark } from './logo'

/**
 * A planned route drawn as a line through connected stops, starting at the depot. Decorative only: it
 * is not data and says nothing about any vehicle. The dashes flow in the direction of travel and the depot
 * ring pulses; both stop when motion is reduced (see index.css).
 */
function RouteLine() {
  const stops = [
    [180, 18],
    [330, 34],
    [500, 14],
    [680, 36],
    [860, 18],
    [1030, 32],
  ]
  const path = `M40 40 ${[...stops, [1160, 16]].map(([x, y]) => `L${x} ${y}`).join(' ')}`
  return (
    <svg className="block h-12 w-full" viewBox="0 0 1200 56" preserveAspectRatio="xMinYMid slice" aria-hidden focusable="false">
      <path d={path} fill="none" stroke="#C4B5FD" strokeOpacity="0.16" strokeWidth="1.5" strokeLinejoin="round" />
      <path d={path} fill="none" stroke="#C4B5FD" strokeOpacity="0.7" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" className="orbit-route-dash" />
      {stops.map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r="3.5" fill="#29263D" stroke="#A5D8F3" strokeWidth="1.5" />
      ))}
      <circle cx="1160" cy="16" r="4" fill="#F5B8D2" />
      <circle cx="40" cy="40" r="9" fill="none" stroke="#C4B5FD" strokeWidth="1.5" className="orbit-hub-pulse" />
      <circle cx="40" cy="40" r="5" fill="#C4B5FD" />
    </svg>
  )
}

const DOT: Record<StatusTone, string> = { ok: 'bg-lav', attention: 'bg-peach', none: 'bg-white/35' }

const HEADING = 'mb-2 text-[11.5px] font-bold uppercase tracking-[0.08em] text-white/60'

/** One line of status. The longer explanation stays available as a tooltip and to screen readers. */
function StatusRow({ line }: { line: StatusLine }) {
  return (
    <li className="flex items-start gap-2.5" title={line.detail}>
      <span className={`mt-[6px] h-2 w-2 shrink-0 rounded-full ${DOT[line.tone]}`} aria-hidden />
      <span className="min-w-0 text-[12.5px] leading-snug">
        <span className="text-white/60">{line.label}: </span>
        <span className="font-semibold text-white">{line.value}</span>
        <span className="sr-only">. {line.detail}</span>
      </span>
    </li>
  )
}

function LinkList({ title, links, page, onGo }: { title: string; links: FooterLink[]; page: PageId; onGo: (p: PageId) => void }) {
  const id = useId()
  return (
    <nav aria-labelledby={id} className="orbit-footer-links">
      <h2 id={id} className={HEADING}>
        {title}
      </h2>
      <ul className="flex flex-col">
        {links.map((l) => (
          <li key={`${l.page}-${l.label}`}>
            <button
              type="button"
              onClick={() => onGo(l.page)}
              aria-current={page === l.page ? 'page' : undefined}
              className="rounded-sm py-[3px] text-left text-[13px] text-white/75 underline-offset-4 outline-offset-2 transition-colors hover:text-white hover:underline focus-visible:text-white focus-visible:outline-lav aria-[current=page]:font-semibold aria-[current=page]:text-lav [@media(pointer:coarse)]:py-2"
            >
              {l.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export function OrbitFooter() {
  const p = usePlanner()
  const telemetry = useTelemetryService()
  const motionOn = useMotionAllowed()
  const statusId = useId()
  const year = new Date().getFullYear()

  const go = (page: PageId) => {
    if (page !== p.page) p.setPage(page)
    // The footer sits below the workspace, so return to the top of the page to show the view that was chosen.
    window.scrollTo({ top: 0, behavior: motionOn ? 'smooth' : 'auto' })
    // The pressed button is below the fold and may be gone after the view changes, so hand focus to the workspace.
    requestAnimationFrame(() => document.getElementById('orbit-main')?.focus({ preventScroll: true }))
  }

  return (
    <footer className="orbit-footer bg-plum text-white/75">
      <div className="border-t border-plum-line">
        <RouteLine />
      </div>
      <div className="mx-auto max-w-[1240px] px-5 lg:px-8">
        <div className="orbit-footer-grid pb-5 pt-1">
          <div className="orbit-footer-brand">
            <div className="flex items-center gap-2.5">
              <LogoMark size={28} />
              <span className="text-[15px] font-extrabold tracking-[0.2em] text-white">ORBIT</span>
            </div>
            <p className="mt-2.5 text-[14px] font-semibold leading-snug text-white">Delivery route planning you can explain.</p>
            <p className="orbit-footer-blurb mt-1 max-w-[36ch] text-[12.5px] leading-relaxed text-white/60">Dispatch, routing and disruption response, running in your browser.</p>
          </div>

          <LinkList title="Workspace" links={FOOTER_WORKSPACE} page={p.page} onGo={go} />
          <LinkList title="Capabilities" links={FOOTER_CAPABILITIES} page={p.page} onGo={go} />

          <section className="orbit-footer-status" aria-labelledby={statusId}>
            <h2 id={statusId} className={HEADING}>
              System status
            </h2>
            <ul className="space-y-1.5">
              <StatusRow line={engineStatus(p.result, p.error)} />
              <StatusRow line={telemetryStatusLine(telemetry)} />
              <StatusRow line={{ label: 'Data', value: 'Sample data', detail: 'Schematic road network and demo deliveries.', tone: 'attention' }} />
            </ul>
          </section>
        </div>

        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-t border-plum-line py-3 text-[12px] leading-snug text-white/60">
          <span>&copy; {year} Orbit</span>
          <span className="max-w-[62ch]">Runs in this browser, so there is no server or API to report on. Sample data and simulation: not connected to GPS hardware or a telematics provider.</span>
        </div>
      </div>
    </footer>
  )
}
