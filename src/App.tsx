import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { GlobeIntro } from './components/intro/GlobeIntro'
import { markIntroSeen, shouldShowIntro } from './components/intro/introSession'
import { OpsStrip } from './components/layout/OpsStrip'
import { OrbitFooter } from './components/layout/OrbitFooter'
import { Workspace } from './components/layout/Workspace'
import { PlannerProvider } from './state/PlannerContext'
import { useMotionAllowed, useSettings } from './state/settings'

export default function App() {
  const settings = useSettings()
  const motionOn = useMotionAllowed()

  // Decided once per page load. The intro plays once per browser session, not on every navigation.
  const [startWithIntro] = useState(shouldShowIntro)
  const [intro, setIntro] = useState(startWithIntro)
  // The workspace mounts as the intro starts to fade, so the route drawing is seen rather than hidden behind it.
  const [workspace, setWorkspace] = useState(!startWithIntro)

  // The in-app motion override is applied as an attribute that the stylesheet reads.
  useEffect(() => {
    const root = document.documentElement
    if (settings.motion === 'system') root.removeAttribute('data-motion')
    else root.setAttribute('data-motion', settings.motion)
  }, [settings.motion])

  const finishIntro = () => {
    markIntroSeen()
    setWorkspace(true)
    setIntro(false)
  }

  return (
    <MotionConfig reducedMotion={settings.motion === 'reduced' ? 'always' : settings.motion === 'full' ? 'never' : 'user'}>
      <PlannerProvider>
        {workspace && (
          <>
            {/* The workspace is exactly one screen tall; the page scrolls on to the snapshot and footer beneath it. */}
            <motion.div
              className="h-screen min-h-0 bg-paper"
              initial={motionOn ? { opacity: 0, scale: 0.992 } : false}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: motionOn ? 0.45 : 0, ease: [0.2, 0.7, 0.2, 1] }}
            >
              <Workspace />
            </motion.div>
            <OpsStrip />
            <OrbitFooter />
          </>
        )}
        <AnimatePresence>{intro && <GlobeIntro onDone={finishIntro} />}</AnimatePresence>
      </PlannerProvider>
    </MotionConfig>
  )
}
