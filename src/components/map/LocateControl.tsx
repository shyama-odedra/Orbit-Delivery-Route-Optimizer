import { useEffect, useRef, useState } from 'react'
import { LOCATE_MESSAGES, LocateError, formatCoordinates, locateOnce, type LocateErrorCode, type LocatedPosition } from '../../location/geolocation'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

type State =
  | { status: 'idle' }
  | { status: 'locating' }
  | { status: 'located'; position: LocatedPosition }
  | { status: 'error'; code: LocateErrorCode }

/**
 * "Locate me". Does nothing until pressed. Shows the device's coordinates and
 * explains why they cannot be drawn on this schematic map. The position stays
 * in this component's state: it is not stored and not sent anywhere.
 */
export function LocateControl() {
  const [state, setState] = useState<State>({ status: 'idle' })
  const [open, setOpen] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const locate = () => {
    setOpen(true)
    setState({ status: 'locating' })
    locateOnce()
      .then((position) => mounted.current && setState({ status: 'located', position }))
      .catch((e: unknown) => mounted.current && setState({ status: 'error', code: e instanceof LocateError ? e.code : 'unknown' }))
  }

  return (
    <>
      <button
        onClick={() => {
          if (open) setOpen(false)
          else if (state.status === 'idle') locate()
          else setOpen(true)
        }}
        aria-label="Locate me"
        aria-expanded={open}
        title="Locate me (asks your browser for your location)"
        className="absolute right-3 top-[148px] flex h-8 w-8 items-center justify-center rounded-md bg-white text-ink-soft shadow-float transition-colors hover:bg-steel-100 hover:text-ink"
      >
        {state.status === 'locating' ? <Icon name="loader" size={16} className="orbit-spin" /> : <Icon name="locate" size={16} />}
      </button>

      {open && (
        <section
          role="region"
          aria-label="Your location"
          aria-live="polite"
          className="absolute right-14 top-[148px] z-10 w-[min(300px,calc(100%-76px))] rounded-md bg-white p-3.5 text-[12.5px] leading-snug text-ink-soft shadow-float"
        >
          <div className="mb-2 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-[13px] font-bold text-ink">
              <Icon name="locate" size={14} className="text-cobalt" /> Your location
            </h3>
            <button onClick={() => setOpen(false)} aria-label="Close location panel" className="rounded p-0.5 text-ink-mute hover:bg-steel-100 hover:text-ink">
              <Icon name="x" size={14} />
            </button>
          </div>

          {state.status === 'idle' && <p>Press the button to ask your browser for your location. Orbit never asks on its own.</p>}

          {state.status === 'locating' && (
            <p className="flex items-center gap-2 font-semibold text-ink">
              <Icon name="loader" size={14} className="orbit-spin text-cobalt" /> Waiting for your browser. Allow the location prompt if it appears.
            </p>
          )}

          {state.status === 'located' && (
            <div className="space-y-2">
              <p className="rounded bg-cobalt-tint px-2 py-1.5 font-mono text-[12.5px] font-semibold text-cobalt-dark">
                {formatCoordinates(state.position.latitude, state.position.longitude)}
              </p>
              <p className="tabular-nums">
                Accuracy: {Number.isFinite(state.position.accuracyM) ? `about ${Math.round(state.position.accuracyM)} m` : 'not reported'}. Fix taken {new Date(state.position.timestamp).toLocaleTimeString()}.
              </p>
              <p className="rounded bg-butter-soft px-2 py-1.5 text-ink">
                <span className="font-bold">Not plotted on the map. </span>
                This map is a schematic sample network measured in map units, with no latitude or longitude, so your position cannot be placed on it without inventing a location. The coordinates are shown on this device only and are not sent anywhere.
              </p>
            </div>
          )}

          {state.status === 'error' && (
            <div className="space-y-2" role="alert">
              <p className="flex items-start gap-1.5 font-bold text-alert">
                <Icon name="x-circle" size={14} className="mt-px shrink-0" /> {LOCATE_MESSAGES[state.code].title}
              </p>
              <p>{LOCATE_MESSAGES[state.code].detail}</p>
            </div>
          )}

          {(state.status === 'located' || state.status === 'error') && (
            <Button size="sm" className="mt-2.5" icon={<Icon name="locate" size={13} />} onClick={locate}>
              {state.status === 'error' ? 'Try again' : 'Locate again'}
            </Button>
          )}
          <p className="mt-2.5 border-t border-steel-200 pt-2 text-[11.5px] text-ink-mute">
            Browsers share location only on HTTPS or localhost. This is your device location, not a vehicle or a delivery stop.
          </p>
        </section>
      )}
    </>
  )
}
