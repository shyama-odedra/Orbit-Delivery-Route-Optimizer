import { useEffect, useMemo, useRef, useState } from 'react'
import type { EngineEvent, EngineEventKind } from '../../engine'
import { STAGE_LABEL, usePlanner } from '../../state/PlannerContext'
import { useMotionAllowed } from '../../state/settings'
import { Chip } from '../ui/Chip'
import { Icon } from '../ui/Icon'
import { Segmented } from '../ui/Segmented'

type Filter = 'all' | 'decisions' | 'stages'

const KIND_LABEL: Record<EngineEventKind, string> = {
  'stage-start': 'Stage',
  'stage-end': 'Stage done',
  summary: 'Summary',
  warning: 'Warning',
  assign: 'Assigned',
  unassigned: 'Not assigned',
  'two-opt-move': '2-opt move',
  'two-opt-route': '2-opt route',
  done: 'Done',
}

const isDecision = (e: EngineEvent) => e.kind === 'assign' || e.kind === 'unassigned' || e.kind === 'two-opt-move' || e.kind === 'two-opt-route' || e.kind === 'warning'
const isStage = (e: EngineEvent) => e.kind === 'stage-start' || e.kind === 'stage-end' || e.kind === 'done'

const ms = (n: number) => `${n < 10 ? n.toFixed(2) : n.toFixed(1)} ms`

/**
 * What the engine actually did, in order. Timestamps are measured with the
 * browser clock during the run. "Step through" only changes how fast YOU read
 * the log; it does not re-run or re-time anything.
 */
export function Timeline() {
  const p = usePlanner()
  const result = p.result
  const motionOn = useMotionAllowed()
  const [filter, setFilter] = useState<Filter>('all')
  const [playing, setPlaying] = useState(false)
  const [pace, setPace] = useState<1 | 2 | 4>(1)
  const rowRefs = useRef(new Map<number, HTMLLIElement>())

  const visible = useMemo(() => {
    if (!result) return []
    return result.events.filter((e) => (filter === 'all' ? true : filter === 'decisions' ? isDecision(e) : isStage(e)))
  }, [result, filter])

  const selectedSeq = p.selectedEventSeq
  const index = selectedSeq === null ? -1 : visible.findIndex((e) => e.seq === selectedSeq)

  // Step playback. The timer is always cleared on pause, finish, unmount or when the log changes.
  useEffect(() => {
    if (!playing) return
    const id = window.setInterval(() => {
      const next = visible[index + 1]
      if (!next) {
        setPlaying(false)
        return
      }
      p.selectEvent(next)
    }, 900 / pace)
    return () => window.clearInterval(id)
  }, [playing, index, pace, visible, p])

  useEffect(() => setPlaying(false), [result])

  useEffect(() => {
    if (selectedSeq === null) return
    rowRefs.current.get(selectedSeq)?.scrollIntoView({ block: 'nearest', behavior: motionOn ? 'smooth' : 'auto' })
  }, [selectedSeq, motionOn])

  if (p.isOptimizing) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-[13px] font-semibold text-ink" role="status">
        <Icon name="loader" size={15} className="orbit-spin text-cobalt" /> Running the routing engine
      </div>
    )
  }

  if (p.error) {
    return (
      <div className="p-4" role="alert">
        <div className="flex items-center gap-2 text-[13px] font-bold text-alert">
          <Icon name="x-circle" size={15} /> The last run was rejected: {p.error}
        </div>
        <ul className="mt-1.5 list-disc pl-6 text-[12.5px] text-ink-soft">
          {p.errorIssues.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      </div>
    )
  }

  if (!result) {
    return (
      <div className="flex h-full items-center justify-center p-4 text-center text-[13px] text-ink-mute">
        No run recorded for the current inputs. Run optimization and every decision the engine makes will be listed here.
      </div>
    )
  }

  const stageEnds = result.events.filter((e) => e.kind === 'stage-end')

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-steel-200 px-4 py-2">
        <div className="flex items-center gap-0.5" role="group" aria-label="Step through recorded events">
          <button
            className="flex h-7 w-7 items-center justify-center rounded text-ink-soft hover:bg-steel-100 disabled:opacity-40"
            aria-label="Previous event"
            title="Previous event"
            disabled={index <= 0}
            onClick={() => {
              setPlaying(false)
              p.selectEvent(visible[Math.max(0, index - 1)])
            }}
          >
            <Icon name="step-back" size={14} />
          </button>
          <button
            className="flex h-7 w-7 items-center justify-center rounded bg-lav text-ink hover:bg-[#B4A1FB] disabled:opacity-40"
            aria-label={playing ? 'Pause stepping' : 'Step through events'}
            title={playing ? 'Pause stepping' : 'Step through events'}
            disabled={visible.length === 0}
            onClick={() => {
              if (!playing && (index < 0 || index >= visible.length - 1)) p.selectEvent(visible[0])
              setPlaying((v) => !v)
            }}
          >
            <Icon name={playing ? 'pause' : 'play'} size={13} />
          </button>
          <button
            className="flex h-7 w-7 items-center justify-center rounded text-ink-soft hover:bg-steel-100 disabled:opacity-40"
            aria-label="Next event"
            title="Next event"
            disabled={index >= visible.length - 1}
            onClick={() => {
              setPlaying(false)
              p.selectEvent(visible[index + 1])
            }}
          >
            <Icon name="step-forward" size={14} />
          </button>
        </div>
        <Segmented
          ariaLabel="Stepping pace"
          size="sm"
          value={String(pace) as '1' | '2' | '4'}
          onChange={(v) => setPace(Number(v) as 1 | 2 | 4)}
          options={[
            { value: '1', label: '1x' },
            { value: '2', label: '2x' },
            { value: '4', label: '4x' },
          ]}
        />
        <Segmented
          ariaLabel="Event filter"
          size="sm"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: result.events.length },
            { value: 'decisions', label: 'Decisions' },
            { value: 'stages', label: 'Stages' },
          ]}
        />
        <span className="text-[12px] text-ink-mute">
          {result.events.length} events, engine time {ms(result.totalEngineMs)} (measured in this browser)
        </span>
      </div>

      <ol className="flex shrink-0 flex-wrap gap-x-5 gap-y-1 border-b border-steel-200 bg-steel-50 px-4 py-1.5 text-[12px]" aria-label="Stage durations">
        {stageEnds.map((e) => (
          <li key={e.seq} className="flex items-center gap-1.5 text-ink-soft">
            <Icon name="check-circle" size={12} className="text-cobalt" />
            <span className="font-semibold text-ink">{e.stage ? STAGE_LABEL[e.stage] : ''}</span>
            <span className="tabular-nums text-ink-mute">{ms(Number(e.data?.durationMs ?? 0))}</span>
          </li>
        ))}
      </ol>

      <ol className="min-h-0 flex-1 overflow-y-auto" aria-label="Recorded engine events">
        {visible.map((e) => {
          const selected = e.seq === selectedSeq
          return (
            <li
              key={e.seq}
              ref={(el) => {
                if (el) rowRefs.current.set(e.seq, el)
                else rowRefs.current.delete(e.seq)
              }}
            >
              <button
                onClick={() => {
                  setPlaying(false)
                  p.selectEvent(e)
                }}
                aria-current={selected ? 'true' : undefined}
                className={`grid w-full grid-cols-[3.5rem_5.5rem_1fr] items-baseline gap-x-3 border-l-2 px-4 py-1 text-left text-[12.5px] transition-colors sm:grid-cols-[4.5rem_6.5rem_1fr] ${
                  selected ? 'border-cobalt bg-cobalt-tint' : 'border-transparent hover:bg-steel-50'
                }`}
              >
                <span className="tabular-nums text-ink-mute">+{ms(e.atMs)}</span>
                <span>
                  <Chip tone={e.kind === 'unassigned' || e.kind === 'warning' ? 'warn' : e.kind === 'two-opt-move' ? 'ready' : 'neutral'}>{KIND_LABEL[e.kind]}</Chip>
                </span>
                <span className="text-ink">{e.message}</span>
              </button>
            </li>
          )
        })}
        {visible.length === 0 && <li className="p-4 text-[12.5px] text-ink-mute">No events match this filter.</li>}
      </ol>
    </div>
  )
}
