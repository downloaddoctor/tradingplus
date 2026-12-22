import { useEffect } from 'react'
import { Icon } from './Icon'
import { useStore } from '../state/store'

const REPLAY_SPEEDS = [1, 2, 5, 10]
const iconBtn = 'icon-btn h-7 w-7'

// Replay transport controls, floating at the bottom-center of the chart area.
export function ReplayBar({ step = 60 }: { step?: number }) {
  const replay = useStore((s) => s.replay)
  const setReplay = useStore((s) => s.setReplay)
  const active = replay.active

  // Keyboard: Left/Right step, Up/Down speed, Space play/pause, Esc exit.
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      const t = e.target as HTMLElement | null
      if (t && t.closest('input, textarea, select, [contenteditable="true"]')) return
      const st = useStore.getState()
      const r = st.replay
      if (!r.active) return
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        st.setReplay({ playing: false, time: Math.max(r.start ?? 0, r.time - step) })
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        st.setReplay({ playing: false, time: r.time + step })
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        const i = Math.max(0, REPLAY_SPEEDS.indexOf(r.speed))
        const next =
          REPLAY_SPEEDS[
            Math.min(REPLAY_SPEEDS.length - 1, Math.max(0, i + (e.key === 'ArrowUp' ? 1 : -1)))
          ]
        st.setReplay({ speed: next })
      } else if (e.code === 'Space') {
        e.preventDefault()
        st.setReplay({ playing: !r.playing })
      } else if (e.key === 'Escape') {
        st.setReplay({ active: false, playing: false, picking: false })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, step])

  if (!replay.active) return null
  return (
    <div
      className="max-md:w-max max-md:[&_button]:min-h-10 max-md:[&_button]:min-w-10 absolute bottom-2 z-[var(--z-hud)] flex -translate-x-1/2 items-center gap-0.5 rounded-md bg-bg/90 px-1.5 py-1 ring-1 ring-border"
      style={{ left: 'calc(50% - var(--price-w) / 2)' }}
    >
      <button
        type="button"
        title="Step back one bar [Left]"
        onClick={() =>
          setReplay({ playing: false, time: Math.max(replay.start ?? 0, replay.time - step) })
        }
        className={iconBtn}
      >
        <Icon name="step-back" size={16} />
      </button>
      <button
        type="button"
        title={replay.playing ? 'Pause [Space]' : 'Play [Space]'}
        onClick={() => setReplay({ playing: !replay.playing })}
        className={iconBtn}
      >
        <Icon name={replay.playing ? 'pause' : 'play'} size={16} />
      </button>
      <button
        type="button"
        title="Step forward one bar [Right]"
        onClick={() => setReplay({ playing: false, time: replay.time + step })}
        className={iconBtn}
      >
        <Icon name="step-forward" size={16} />
      </button>
      <button
        type="button"
        title="Replay speed [Up] [Down]"
        onClick={() =>
          setReplay({
            speed: REPLAY_SPEEDS[(REPLAY_SPEEDS.indexOf(replay.speed) + 1) % REPLAY_SPEEDS.length]
          })
        }
        className="rounded-md px-1.5 py-1 text-[11px] font-semibold text-fg hover:bg-border"
      >
        {replay.speed}x
      </button>
      <button
        type="button"
        title="Exit replay [Esc]"
        onClick={() => setReplay({ active: false, playing: false, picking: false })}
        className="rounded-md px-1.5 py-1 text-[11px] font-semibold text-fg hover:bg-border"
      >
        Exit
      </button>
    </div>
  )
}
