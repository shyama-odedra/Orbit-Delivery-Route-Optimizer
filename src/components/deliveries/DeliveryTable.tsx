import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { nodeName, usePlanner } from '../../state/PlannerContext'
import { useReplayReachedIds } from '../../state/replayStore'
import { STATUS_LABEL, getDeliveryStatus, type DeliveryStatus } from '../../state/status'
import { fmtKg, titleCase } from '../../utils/format'
import { Chip, type Tone } from '../ui/Chip'
import { Select } from '../ui/Fields'
import { Segmented } from '../ui/Segmented'
import { SampleBadge } from '../ui/DatasetNotice'

type Filter = 'all' | DeliveryStatus

const TONE: Record<DeliveryStatus, Tone> = {
  pending: 'neutral',
  assigned: 'ready',
  completed: 'neutral',
  delayed: 'warn',
}

const PRIORITY_COLOR = { high: '#B3261E', medium: '#FFD0AE', low: '#A39BB8' } as const

export function DeliveryTable() {
  const p = usePlanner()
  const reached = useReplayReachedIds()
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [vehicle, setVehicle] = useState('all')

  const rows = useMemo(
    () =>
      p.deliveries.map((d) => ({
        delivery: d,
        status: getDeliveryStatus(d, p.stopInfo, reached),
        info: p.stopInfo.get(d.id),
      })),
    [p.deliveries, p.stopInfo, reached],
  )

  const count = (s: DeliveryStatus) => rows.filter((r) => r.status === s).length
  const q = query.trim().toLowerCase()
  const visible = rows
    .filter((r) => filter === 'all' || r.status === filter)
    .filter((r) => vehicle === 'all' || r.info?.vehicleId === vehicle)
    .filter(
      (r) =>
        !q ||
        r.delivery.id.toLowerCase().includes(q) ||
        r.delivery.recipient.toLowerCase().includes(q) ||
        nodeName(r.delivery.nodeId).toLowerCase().includes(q),
    )
    // Group by vehicle and stop order when a plan exists, otherwise keep the order received.
    .sort((a, b) =>
      p.plan && a.info && b.info
        ? a.info.vehicleId.localeCompare(b.info.vehicleId) || a.info.stopNumber - b.info.stopNumber
        : 0,
    )

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="shrink-0 space-y-3 border-b border-steel-200 px-5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-bold text-ink">Deliveries</h2>
              <SampleBadge />
            </div>
            <p className="text-[12.5px] text-ink-mute">
              {visible.length} of {rows.length} shown
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-mute" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search ID, place or recipient"
                aria-label="Search deliveries"
                className="h-8 w-[210px] rounded border border-steel-300 bg-white pl-8 pr-2.5 text-[13px] text-ink placeholder:text-ink-mute/70 hover:border-steel-400 focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/20"
              />
            </div>
            <Select aria-label="Filter by vehicle" className="w-[130px]" value={vehicle} onChange={(e) => setVehicle(e.target.value)}>
              <option value="all">All vehicles</option>
              {p.vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.id}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <Segmented
          ariaLabel="Filter deliveries by status"
          size="sm"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: rows.length },
            { value: 'pending', label: 'Pending', count: count('pending') },
            { value: 'assigned', label: 'Assigned', count: count('assigned') },
            { value: 'completed', label: 'Completed', count: count('completed') },
            { value: 'delayed', label: 'Delayed', count: count('delayed') },
          ]}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[700px] border-collapse text-left text-[13px]">
          <thead className="sticky top-0 z-10 bg-white text-[11.5px] font-semibold text-ink-mute shadow-[0_1px_0_#DFD9EB]">
            <tr>
              <th className="py-2.5 pl-5 pr-3 font-semibold">Delivery</th>
              <th className="px-3 font-semibold">Destination</th>
              <th className="px-3 text-right font-semibold">Weight</th>
              <th className="px-3 font-semibold">Priority</th>
              <th className="px-3 font-semibold">Vehicle</th>
              <th className="px-3 text-right font-semibold">Stop</th>
              <th className="py-2.5 pl-3 pr-5 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(({ delivery: d, status, info }) => {
              const selected = p.selectedDeliveryId === d.id
              return (
                <tr
                  key={d.id}
                  onClick={() => p.selectDelivery(selected ? null : d.id)}
                  className={`cursor-pointer border-b border-steel-100 transition-colors hover:bg-steel-50 ${selected ? 'bg-cobalt-tint/60' : ''}`}
                >
                  <td className="py-2.5 pl-5 pr-3 font-bold text-ink">{d.id}</td>
                  <td className="px-3">
                    <div className="font-semibold text-ink">{nodeName(d.nodeId)}</div>
                    <div className="text-[11.5px] text-ink-mute">{d.recipient}</div>
                  </td>
                  <td className="px-3 text-right tabular-nums text-ink">{fmtKg(d.weightKg)}</td>
                  <td className="px-3">
                    <span className="flex items-center gap-2 text-ink-soft">
                      <span className="h-2 w-2 rounded-full" style={{ background: PRIORITY_COLOR[d.priority] }} />
                      {titleCase(d.priority)}
                    </span>
                  </td>
                  <td className="px-3 font-semibold text-ink">{info ? info.vehicleId : <span className="font-normal text-ink-mute">&ndash;</span>}</td>
                  <td className="px-3 text-right tabular-nums text-ink">{info ? info.stopNumber : <span className="text-ink-mute">&ndash;</span>}</td>
                  <td className="py-2.5 pl-3 pr-5">
                    <Chip tone={TONE[status]}>{STATUS_LABEL[status]}</Chip>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {visible.length === 0 && (
          <p className="px-5 py-10 text-center text-[13px] text-ink-mute">No deliveries match these filters.</p>
        )}
      </div>
    </div>
  )
}
