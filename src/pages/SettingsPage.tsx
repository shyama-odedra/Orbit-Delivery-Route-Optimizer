import type { ReactNode } from 'react'
import { MOTION_LABEL } from '../components/explorer/Explorers'
import { Button } from '../components/ui/Button'
import { DatasetNotice } from '../components/ui/DatasetNotice'
import { Segmented } from '../components/ui/Segmented'
import { INTRO_SEEN_KEY } from '../components/intro/introSession'
import { NO_TELEMETRY_STATUS } from '../location/vehicleTelemetry'
import { PRESET_LABEL, layoutStore, useLayout, type PresetId } from '../state/layout'
import { settingsStore, useSettings, type IntroPreference, type MotionPreference } from '../state/settings'

function Group({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6 border-b border-steel-200 py-6 first:pt-0">
      <h3 className="mb-3 text-[15px] font-bold text-ink">{title}</h3>
      <div className="space-y-3 text-[13px] leading-relaxed text-ink-soft">{children}</div>
    </section>
  )
}

export function SettingsPage() {
  const s = useSettings()
  const layout = useLayout()
  return (
    <div className="h-full overflow-y-auto bg-paper">
      <div className="mx-auto max-w-[680px] px-5 py-6 lg:px-8">
        <h2 className="mb-5 text-[20px] font-extrabold tracking-tight text-ink">Settings</h2>

        <Group id="settings-motion" title="Motion">
          <p>Route drawing, panel sliding and the intro are short and optional. "Follow system" respects your operating system's reduce-motion setting.</p>
          <Segmented
            ariaLabel="Motion preference"
            value={s.motion}
            onChange={(v: MotionPreference) => settingsStore.set({ motion: v })}
            options={(['system', 'reduced', 'full'] as MotionPreference[]).map((m) => ({ value: m, label: MOTION_LABEL[m] }))}
          />
          <p className="text-[12px] text-ink-mute">Route replay speed is set from the replay controls on the map.</p>
        </Group>

        <Group id="settings-intro" title="Globe intro">
          <p>The intro plays for about two seconds, once per browser session, and can always be skipped with Esc or the Skip button. It is not shown when motion is reduced.</p>
          <Segmented
            ariaLabel="Intro preference"
            value={s.intro}
            onChange={(v: IntroPreference) => settingsStore.set({ intro: v })}
            options={[
              { value: 'session', label: 'Once per session' },
              { value: 'never', label: 'Never' },
            ]}
          />
          <div>
            <Button
              size="sm"
              onClick={() => {
                try {
                  window.sessionStorage.removeItem(INTRO_SEEN_KEY)
                } catch {
                  /* ignore */
                }
                settingsStore.set({ intro: 'session', motion: s.motion === 'reduced' ? 'system' : s.motion })
                window.location.reload()
              }}
            >
              Show the intro again
            </Button>
          </div>
        </Group>

        <Group id="settings-layout" title="Workspace layout">
          <p>Panel sizes and visibility are remembered for this browser session. Changing layout never clears your plan, selection or results.</p>
          <Segmented
            ariaLabel="Layout preset"
            value={layout.preset}
            onChange={(v) => v !== 'custom' && layoutStore.applyPreset(v as PresetId)}
            options={(Object.keys(PRESET_LABEL) as PresetId[]).map((id) => ({ value: id, label: PRESET_LABEL[id] }))}
          />
          <p className="text-[12px] text-ink-mute">
            Current: {layout.preset === 'custom' ? 'custom (adjusted by hand)' : PRESET_LABEL[layout.preset]}. Explorer {layout.explorerOpen ? `${layout.explorerW}px` : 'closed'}, inspector{' '}
            {layout.inspectorOpen ? `${layout.inspectorW}px` : 'closed'}, timeline {layout.timelineOpen ? `${layout.timelineH}px` : 'closed'}.
          </p>
          <div>
            <Button size="sm" onClick={() => layoutStore.reset()}>
              Reset layout
            </Button>
          </div>
        </Group>

        <Group id="settings-about" title="About this build">
          <DatasetNotice />
          <ul className="list-disc space-y-1 pl-5">
            <li>Routing runs entirely in your browser. Nothing you enter is sent to a server.</li>
            <li>No live traffic: travel times use fixed road-class speeds.</li>
            <li>{NO_TELEMETRY_STATUS.connected ? '' : NO_TELEMETRY_STATUS.reason}</li>
            <li>"Locate me" reads your device location only when you press it, and only to display it.</li>
          </ul>
        </Group>
      </div>
    </div>
  )
}
