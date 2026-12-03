import { useSyncExternalStore } from 'react'

// ---------------------------------------------------------------------------
// User settings that are safe to keep between visits. Nothing here is personal
// data: it is only how the interface behaves. Stored in localStorage when the
// browser allows it, in memory otherwise.
// ---------------------------------------------------------------------------

export type MotionPreference = 'system' | 'reduced' | 'full'
export type IntroPreference = 'session' | 'never'

export interface Settings {
  /** "system" follows the operating system's reduce-motion setting. */
  motion: MotionPreference
  /** "session" shows the globe intro once per browser session. */
  intro: IntroPreference
  /** Replay speed multiplier for route replay. */
  replaySpeed: 0.5 | 1 | 2 | 4
}

export const DEFAULT_SETTINGS: Settings = { motion: 'system', intro: 'session', replaySpeed: 1 }
const KEY = 'orbit.settings.v1'

export function parseSettings(raw: string | null): Settings {
  if (!raw) return DEFAULT_SETTINGS
  try {
    const v = JSON.parse(raw) as Partial<Settings>
    return {
      motion: v.motion === 'reduced' || v.motion === 'full' ? v.motion : 'system',
      intro: v.intro === 'never' ? 'never' : 'session',
      replaySpeed: v.replaySpeed === 0.5 || v.replaySpeed === 2 || v.replaySpeed === 4 ? v.replaySpeed : 1,
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

function load(): Settings {
  try {
    return parseSettings(window.localStorage.getItem(KEY))
  } catch {
    return DEFAULT_SETTINGS // storage blocked (private mode, policy)
  }
}

let state: Settings = typeof window === 'undefined' ? DEFAULT_SETTINGS : load()
const listeners = new Set<() => void>()

export const settingsStore = {
  subscribe(l: () => void) {
    listeners.add(l)
    return () => listeners.delete(l)
  },
  get: () => state,
  set(patch: Partial<Settings>) {
    state = { ...state, ...patch }
    try {
      window.localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      /* keep working in memory */
    }
    listeners.forEach((l) => l())
  },
}

export const useSettings = (): Settings => useSyncExternalStore(settingsStore.subscribe, settingsStore.get)

const systemReduces = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** True when non-essential motion should run. Respects both the OS setting and the in-app override. */
export function motionAllowed(s: Settings = state): boolean {
  if (s.motion === 'reduced') return false
  if (s.motion === 'full') return true
  return !systemReduces()
}

export function useMotionAllowed(): boolean {
  const s = useSettings()
  return motionAllowed(s)
}
