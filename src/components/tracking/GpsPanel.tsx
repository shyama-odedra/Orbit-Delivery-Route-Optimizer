import { useEffect, useState } from 'react'
import { LOCATE_MESSAGES, formatCoordinates } from '../../location/geolocation'
import type { ReporterIssue, ReporterStatus } from '../../location/gpsReporter'
import { ageText } from '../../location/vehicleStatus'
import { usePlanner } from '../../state/PlannerContext'
import { gpsReporter, useGpsReporter } from '../../state/trackingStore'
import { Button } from '../ui/Button'
import { Chip, type Tone } from '../ui/Chip'
import { Select } from '../ui/Fields'
import { Icon } from '../ui/Icon'

// The backend only accepts ids of this shape (see server/server.ts).
const BACKEND_ID = /^[A-Za-z0-9_-]{1,32}$/

type Permission = 'granted' | 'denied' | 'prompt' | 'unknown'

/** Reads the browser's location permission without triggering the permission prompt. */
function useGeoPermission(): Permission {
  const [perm, setPerm] = useState<Permission>('unknown')
  useEffect(() => {
    let status: PermissionStatus | null = null
    let cancelled = false
    const read = () => {
      if (status) setPerm(status.state)
    }
    try {
      navigator.permissions
        ?.query({ name: 'geolocation' as PermissionName })
        .then((s) => {
          if (cancelled) return
          status = s
          read()
          s.addEventListener('change', read)
        })
        .catch(() => undefined)
    } catch {
      /* some browsers do not support querying geolocation: stay "unknown" */
    }
    return () => {
      cancelled = true
      status?.removeEventListener('change', read)
    }
  }, [])
  return perm
}

const PERMISSION_TEXT: Record<Permission, string> = {
  granted: 'Allowed for this site',
  denied: 'Blocked in the browser settings',
  prompt: 'Not asked yet. The browser asks when you press Start.',
  unknown: 'Unknown. This browser does not report it; it asks when you press Start.',
}

const STATUS: Record<ReporterStatus, { label: string; tone: Tone }> = {
  idle: { label: 'Not sending', tone: 'neutral' },
  'waiting-for-fix': { label: 'Waiting for the first position', tone: 'active' },
  tracking: { label: 'Sending real GPS', tone: 'ready' },
}

function issueText(i: ReporterIssue): { title: string; detail: string } {
  switch (i.kind) {
    case 'location':
      return LOCATE_MESSAGES[i.code]
    case 'network':
      return { title: 'Backend problem', detail: i.message }
    case 'rejected':
      return { title: 'The backend rejected the report', detail: i.message }
    case 'invalid-response':
      return { title: 'Unexpected backend response', detail: i.message }
  }
}

const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between gap-3 py-0.5">
    <dt className="text-ink-mute">{k}</dt>
    <dd className="text-right font-semibold tabular-nums text-ink">{v}</dd>
  </div>
)

/**
 * "Send this device's GPS": start and stop the browser location watch for one fleet vehicle and
 * post it to the Orbit backend. This is REAL location data from this device, never simulated.
 */
export function GpsPanel() {
  const p = usePlanner()
  const r = useGpsReporter()
  const permission = useGeoPermission()
  const [choice, setChoice] = useState(p.vehicles[0]?.id ?? '')
  const [, setTick] = useState(0)
  // Ages change with time even when nothing arrives.
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 1000)
    return () => window.clearInterval(id)
  }, [])

  const running = r.status !== 'idle'
  const chosen = p.vehicles.some((v) => v.id === choice) ? choice : p.vehicles[0]?.id ?? ''
  const idOk = BACKEND_ID.test(chosen)
  const insecure = typeof window !== 'undefined' && window.isSecureContext === false
  const now = Date.now()
  const st = STATUS[r.status]
  const issue = r.issue ? issueText(r.issue) : null

  return (
    <section className="rounded-md border border-steel-200 bg-white p-4" aria-label="Browser GPS">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[14px] font-bold text-ink">Send this device&apos;s GPS</h3>
        <Chip tone={st.tone}>{st.label}</Chip>
        <Chip>Real device location, not simulated</Chip>
      </div>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-mute">
        Pick the vehicle this device stands for, then press Start. Orbit asks the browser for your location and sends it to the Orbit backend running on your computer about every 3 seconds, only while this is on. Stop ends it, and leaving this page stops it too. The backend keeps only the latest position, in memory.
      </p>

      {insecure && (
        <p className="mt-2 flex items-start gap-2 rounded-md bg-butter-soft px-3 py-2 text-[12.5px] leading-snug text-ink" role="note">
          <Icon name="info" size={14} className="mt-0.5 shrink-0" />
          <span>Browsers only share location on HTTPS pages or on localhost. This page is neither, so Start will be refused. See the phone steps in the README.</span>
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-[12.5px] text-ink-soft">
          Vehicle
          <Select className="w-[130px]" value={running ? (r.vehicleId ?? chosen) : chosen} disabled={running} onChange={(e) => setChoice(e.target.value)} aria-label="Vehicle this device reports for">
            {p.vehicles.map((v) => (
              <option key={v.id} value={v.id}>{v.id}</option>
            ))}
          </Select>
        </label>
        {running ? (
          <Button icon={<Icon name="pause" size={13} />} onClick={() => gpsReporter.stop()}>Stop GPS</Button>
        ) : (
          <Button variant="primary" icon={<Icon name="locate" size={13} />} disabled={!chosen || !idOk} onClick={() => gpsReporter.start(chosen)}>Start GPS</Button>
        )}
      </div>
      {chosen && !idOk && !running && <p className="mt-2 text-[12px] text-alert" role="alert">The backend accepts ids of 1 to 32 letters, digits, - or _. Rename {chosen} in Fleet to track it.</p>}

      <dl className="mt-3 text-[12.5px]">
        <Row k="Browser permission" v={PERMISSION_TEXT[permission]} />
        <Row k="Tracking" v={r.status === 'idle' ? 'off' : `on, as ${r.vehicleId}`} />
        <Row k="Latest position" v={r.lastFix ? formatCoordinates(r.lastFix.latitude, r.lastFix.longitude, 5) : 'none yet'} />
        <Row k="Accuracy" v={r.lastFix?.accuracyM != null ? `about ${Math.round(r.lastFix.accuracyM)} m` : 'not reported'} />
        <Row k="Position taken" v={r.lastFix ? ageText(now - r.lastFix.atMs) : 'never'} />
        <Row k="Last accepted by the backend" v={r.lastSentAtMs ? `${ageText(now - r.lastSentAtMs)} (${new Date(r.lastSentAtMs).toLocaleTimeString()})` : 'never'} />
        <Row k="Reports sent, failed" v={`${r.sent}, ${r.failed}`} />
      </dl>

      {issue && (
        <p className="mt-2 text-[12.5px] leading-snug text-alert" role="alert">
          <span className="font-bold">{issue.title}.</span> {issue.detail}
        </p>
      )}
      <p className="mt-2 text-[11.5px] leading-snug text-ink-mute" aria-live="polite">
        To see the position here, also connect the backend feed below. Reports appear in the table once the backend has accepted them and Orbit&apos;s own checks have passed.
      </p>
    </section>
  )
}
