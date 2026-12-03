import { Plus, RotateCcw, Route, X } from 'lucide-react'
import { useState } from 'react'
import { depotNodes } from '../../data/cityNetwork'
import type { Priority } from '../../engine'
import { nodeName, usePlanner } from '../../state/PlannerContext'
import { fmtKg, titleCase } from '../../utils/format'
import { Button, IconButton } from '../ui/Button'
import { NumberField, SectionLabel, Select } from '../ui/Fields'
import { Chip } from '../ui/Chip'
import { FleetEditor } from '../fleet/FleetEditor'
import { fromLocalInputValue, parseInstant, toLocalInputValue } from '../../domain/time'
import { Icon } from '../ui/Icon'

const PRIORITIES: Priority[] = ['high', 'medium', 'low']

function PriorityOptions() {
  return (
    <>
      {PRIORITIES.map((pr) => (
        <option key={pr} value={pr}>
          {titleCase(pr)}
        </option>
      ))}
    </>
  )
}

function DepotSection() {
  const { depotId, setDepot } = usePlanner()
  return (
    <section className="space-y-2 px-4 py-3.5">
      <SectionLabel>Depot</SectionLabel>
      <Select aria-label="Depot" value={depotId} onChange={(e) => setDepot(e.target.value)}>
        {depotNodes.map((n) => (
          <option key={n.id} value={n.id}>
            {n.name}
          </option>
        ))}
      </Select>
    </section>
  )
}

function FleetSection() {
  const { vehicles, setVehicles, deliveries } = usePlanner()
  return (
    <section className="space-y-2.5 border-t border-steel-200 px-4 py-3.5">
      <SectionLabel aside={`${vehicles.length} vehicle${vehicles.length === 1 ? '' : 's'}`}>Fleet</SectionLabel>
      <FleetEditor vehicles={vehicles} onChange={setVehicles} deliveries={deliveries} />
    </section>
  )
}

function TimingSection() {
  const { startMs, setStartMs, bufferMinutes, setBufferMinutes } = usePlanner()
  const [error, setError] = useState<string | null>(null)
  return (
    <section className="space-y-2 border-t border-steel-200 px-4 py-3.5">
      <SectionLabel>Departure and ETA assumptions</SectionLabel>
      <label className="block text-[12px] text-ink-soft">
        Assumed departure (your local time)
        <input
          type="datetime-local"
          aria-label="Assumed departure time"
          className="mt-1 h-8 w-full rounded border border-steel-300 bg-white px-2 text-[13px] text-ink focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/20"
          value={toLocalInputValue(startMs)}
          onChange={(e) => {
            const r = fromLocalInputValue(e.target.value)
            setError(r.ok ? null : r.reason)
            if (r.ok) setStartMs(r.ms)
          }}
        />
      </label>
      {error && <p className="text-[12px] text-alert" role="alert">{error}</p>}
      <label className="flex items-center justify-between gap-2 text-[12px] text-ink-soft">
        Extra minutes per stop (buffer)
        <input
          type="number"
          min={0}
          aria-label="Buffer minutes per stop"
          className="h-8 w-[72px] rounded border border-steel-300 bg-white px-2 text-right text-[13px] tabular-nums text-ink focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/20"
          value={bufferMinutes}
          onChange={(e) => setBufferMinutes(Number(e.target.value))}
        />
      </label>
      <p className="text-[11.5px] leading-snug text-ink-mute">Estimated from road-class speeds and service time. No live traffic or weather.</p>
    </section>
  )
}

function DeadlineField({ id, deadline, onChange }: { id: string; deadline?: string; onChange: (iso: string | undefined) => void }) {
  const parsed = deadline === undefined ? null : parseInstant(deadline)
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="col-span-full flex flex-wrap items-center gap-x-2 gap-y-0.5 pb-0.5">
      <label className="flex items-center gap-1.5 text-[11.5px] text-ink-mute">
        Deadline
        <input
          type="datetime-local"
          aria-label={`${id} deadline`}
          className="h-7 rounded border border-steel-300 bg-white px-1.5 text-[12px] text-ink focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/20"
          value={parsed && parsed.ok ? toLocalInputValue(parsed.ms) : ''}
          onChange={(e) => {
            if (e.target.value === '') {
              setError(null)
              onChange(undefined)
              return
            }
            const r = fromLocalInputValue(e.target.value)
            setError(r.ok ? null : r.reason)
            if (r.ok && r.iso) onChange(r.iso)
          }}
        />
      </label>
      {deadline !== undefined && (
        <button className="text-[11.5px] font-semibold text-cobalt-dark underline-offset-2 hover:underline" onClick={() => onChange(undefined)} aria-label={`Clear ${id} deadline`}>
          Clear
        </button>
      )}
      {parsed && !parsed.ok && <span className="text-[11.5px] text-alert">Invalid deadline: {parsed.reason}</span>}
      {error && <span className="text-[11.5px] text-alert" role="alert">{error}</span>}
    </div>
  )
}

function AddDelivery() {
  const { freeLocalities, addDelivery } = usePlanner()
  const [nodeId, setNodeId] = useState('')
  const [weight, setWeight] = useState(30)
  const [priority, setPriority] = useState<Priority>('medium')

  if (freeLocalities.length === 0) {
    return <p className="px-4 pb-3 text-[12px] text-ink-mute">Every locality on the map already has a delivery.</p>
  }

  const effective = freeLocalities.some((n) => n.id === nodeId) ? nodeId : ''
  return (
    <div className="grid grid-cols-[1fr_66px_82px] gap-1.5 px-4 pb-3.5">
      <Select aria-label="Destination" className="col-span-3" value={effective} onChange={(e) => setNodeId(e.target.value)}>
        <option value="">Add a destination</option>
        {freeLocalities.map((n) => (
          <option key={n.id} value={n.id}>
            {n.name}
          </option>
        ))}
      </Select>
      <div className="col-span-1">
        <NumberField aria-label="Weight in kilograms" value={weight} suffix="kg" onValue={setWeight} />
      </div>
      <Select aria-label="Priority" className="col-span-1" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
        <PriorityOptions />
      </Select>
      <Button
        variant="secondary"
        icon={<Plus size={14} />}
        disabled={!effective}
        onClick={() => {
          addDelivery(effective, weight, priority)
          setNodeId('')
        }}
      >
        Add
      </Button>
    </div>
  )
}

function DeliveriesSection() {
  const p = usePlanner()
  const open = p.deliveries.filter((d) => !d.completed)
  return (
    <section className="border-t border-steel-200">
      <div className="px-4 pb-2 pt-3.5">
        <SectionLabel aside={`${open.length} to deliver`}>Deliveries</SectionLabel>
      </div>
      <ul>
        {p.deliveries.map((d) => {
          const selected = p.selectedDeliveryId === d.id
          return (
            <li
              key={d.id}
              className={`group grid grid-cols-[1fr_62px_82px_22px] items-center gap-x-1.5 gap-y-0.5 border-l-2 px-4 py-1.5 transition-colors ${
                selected ? 'border-cobalt bg-cobalt-tint' : 'border-transparent hover:bg-steel-50'
              }`}
            >
              <button className="min-w-0 text-left" onClick={() => p.selectDelivery(selected ? null : d.id)}>
                <div className={`truncate text-[12.5px] font-semibold ${d.completed ? 'text-ink-mute' : 'text-ink'}`}>
                  {nodeName(d.nodeId)}
                </div>
                <div className="truncate text-[11.5px] text-ink-mute">
                  {d.id} &middot; {d.recipient}
                </div>
              </button>
              {d.completed ? (
                <div className="col-span-2 flex items-center justify-end gap-1.5 pr-1">
                  <span className="text-[12px] tabular-nums text-ink-mute">{fmtKg(d.weightKg)}</span>
                  <Chip>Completed</Chip>
                </div>
              ) : (
                <>
                  <NumberField
                    aria-label={`${d.id} weight in kilograms`}
                    value={d.weightKg}
                    suffix="kg"
                    onValue={(n) => p.updateDelivery(d.id, { weightKg: n })}
                  />
                  <Select
                    aria-label={`${d.id} priority`}
                    value={d.priority}
                    onChange={(e) => p.updateDelivery(d.id, { priority: e.target.value as Priority })}
                  >
                    <PriorityOptions />
                  </Select>
                </>
              )}
              {!d.completed && <DeadlineField id={d.id} deadline={d.deadline} onChange={(iso) => p.updateDelivery(d.id, { deadline: iso })} />}
              <IconButton
                label={`Remove ${d.id}`}
                className="!h-[22px] !w-[22px] opacity-0 group-hover:opacity-100 focus:opacity-100"
                onClick={() => p.removeDelivery(d.id)}
              >
                <X size={13} />
              </IconButton>
            </li>
          )
        })}
      </ul>
      <div className="pt-2">
        <AddDelivery />
      </div>
    </section>
  )
}

/** Shown while the engine runs. The engine takes milliseconds, so this is a single honest state, not staged steps. */
function Progress() {
  return (
    <div className="flex items-center gap-2.5 text-[12.5px] font-semibold text-ink" role="status">
      <Icon name="loader" size={15} className="orbit-spin text-cobalt" />
      Running the routing engine
    </div>
  )
}

function RunBar() {
  const p = usePlanner()
  const open = p.deliveries.filter((d) => !d.completed)
  const loadKg = open.reduce((s, d) => s + d.weightKg, 0)
  const capacityKg = p.vehicles.reduce((s, v) => s + v.capacityKg, 0)
  const over = loadKg > capacityKg

  return (
    <div className="shrink-0 border-t border-steel-200 bg-white px-4 py-3.5">
      {p.isOptimizing ? (
        <Progress />
      ) : (
        <div className="space-y-3">
          <div className="flex items-baseline justify-between text-[12.5px]">
            <span className="text-ink-soft">
              <span className="font-semibold text-ink">{open.length}</span> deliveries,{' '}
              <span className="font-semibold text-ink">{fmtKg(loadKg)}</span>
            </span>
            <span className={over ? 'font-semibold text-alert' : 'text-ink-mute'}>Fleet {fmtKg(capacityKg)}</span>
          </div>
          {over && (
            <p className="text-[12px] leading-snug text-alert">
              Load exceeds fleet capacity by {fmtKg(loadKg - capacityKg)}. Some deliveries will stay pending.
            </p>
          )}
          {p.error && (
            <div className="rounded-md border border-alert/30 bg-alert-tint p-2.5 text-[12px] leading-snug text-alert" role="alert">
              <div className="flex items-center gap-1.5 font-bold">
                <Icon name="x-circle" size={14} /> {p.error}
              </div>
              {p.errorIssues.length > 0 && (
                <ul className="mt-1 list-disc pl-5 text-ink">
                  {p.errorIssues.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            icon={<Route size={16} />}
            disabled={open.length === 0}
            onClick={p.runOptimization}
          >
            Run optimization
          </Button>
        </div>
      )}
    </div>
  )
}

export function PlanningPanel() {
  const { resetSample, isOptimizing } = usePlanner()
  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-white">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-steel-200 px-4">
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-ink-mute">Editable demo inputs</span>
          <Chip tone="warn">Sample data</Chip>
        </div>
        <button
          onClick={resetSample}
          disabled={isOptimizing}
          className="flex items-center gap-1.5 text-[12px] font-semibold text-ink-mute transition-colors hover:text-ink disabled:opacity-40"
        >
          <RotateCcw size={12} /> Reset sample
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <fieldset disabled={isOptimizing} className="m-0 min-w-0 border-0 p-0">
          <DepotSection />
          <FleetSection />
          <TimingSection />
          <DeliveriesSection />
        </fieldset>
      </div>
      <RunBar />
    </div>
  )
}
