import { motionAllowed, settingsStore } from '../../state/settings'

export const INTRO_SEEN_KEY = 'orbit.intro.seen'

/** The intro plays once per browser session, unless motion is reduced or the person turned it off. */
export function shouldShowIntro(): boolean {
  if (settingsStore.get().intro === 'never') return false
  if (!motionAllowed()) return false
  try {
    return window.sessionStorage.getItem(INTRO_SEEN_KEY) === null
  } catch {
    return true // storage blocked: still show it, but it will not be remembered
  }
}

export function markIntroSeen(): void {
  try {
    window.sessionStorage.setItem(INTRO_SEEN_KEY, '1')
  } catch {
    /* ignore */
  }
}
