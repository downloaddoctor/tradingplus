import { useEffect } from 'react'
import type { MutableRefObject } from 'react'
import { panViewport } from '@tradingplus/chart-engine'
import type { Viewport } from '@tradingplus/chart-engine'
import { useStore } from '../state/store'

interface PanState {
  panStep: number
  timeframe: number
  onViewport: (vp: Viewport) => void
}

interface Refs {
  panState: MutableRefObject<PanState>
  viewport: MutableRefObject<Viewport | null>
  shiftHeld: MutableRefObject<boolean>
  navStep: MutableRefObject<((dir: -1 | 1) => void) | null>
}

// Left/Right arrow panning: each key step adds to a remaining distance that a rAF loop eases out (~90ms), held keys repeat after 260ms.
export function useKeyboardPan(refs: Refs): void {
  useEffect(() => {
    const { panState, viewport, shiftHeld, navStep } = refs
    let heldDir: 'left' | 'right' | null = null
    let repeatTimer = 0
    let delayTimer = 0

    const stopRepeat = () => {
      window.clearTimeout(delayTimer)
      window.clearInterval(repeatTimer)
    }

    let remaining = 0
    let glideRaf = 0
    let glideLast = 0
    const glide = () => {
      const now = performance.now()
      const dt = Math.min(48, now - glideLast)
      glideLast = now
      const s = panState.current
      const cur = viewport.current
      if (!cur || Math.abs(remaining) < 1e-6) {
        remaining = 0
        glideRaf = 0
        return
      }
      const span = cur.right - cur.left || 1
      const done = Math.abs(remaining) < span * 0.0002
      const move = done ? remaining : remaining * (1 - Math.exp(-dt / 90))
      remaining -= move
      s.onViewport(panViewport(cur, move))
      glideRaf = remaining === 0 ? 0 : requestAnimationFrame(glide)
    }
    const panOne = () => {
      const s = panState.current
      if (!heldDir || !viewport.current) return
      const mult = shiftHeld.current ? 3 : 1
      const seconds = (s.panStep || 15) * (s.timeframe || 60) * mult
      remaining += heldDir === 'left' ? -seconds : seconds
      if (!glideRaf) {
        glideLast = performance.now()
        glideRaf = requestAnimationFrame(glide)
      }
    }

    const startPan = (dir: 'left' | 'right') => {
      if (heldDir === dir) return
      heldDir = dir
      stopRepeat()
      panOne()
      delayTimer = window.setTimeout(() => {
        repeatTimer = window.setInterval(panOne, 60)
      }, 260)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      shiftHeld.current = e.shiftKey
      // Replay owns Left/Right (step bars), so the chart must not pan.
      if (useStore.getState().replay.active) {
        if (heldDir) {
          heldDir = null
          stopRepeat()
        }
        return
      }
      // Caps Lock on: Left/Right step the navigator (previous/next label, alert or trade point) instead of panning.
      if (
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
        e.getModifierState('CapsLock') &&
        navStep.current
      ) {
        e.preventDefault()
        navStep.current(e.key === 'ArrowLeft' ? -1 : 1)
        return
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        startPan('left')
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        startPan('right')
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftHeld.current = false
      const dir = e.key === 'ArrowLeft' ? 'left' : e.key === 'ArrowRight' ? 'right' : null
      if (dir && heldDir === dir) {
        heldDir = null
        stopRepeat()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      stopRepeat()
      if (glideRaf) cancelAnimationFrame(glideRaf)
    }
    // refs are stable ref objects
  }, [])
}
