import { createContext, useContext, useLayoutEffect, useState } from 'react'
import type { ShadeSpec } from '@tradingplus/chart-engine'
import { themeVar } from '../state/themeValues'

export interface ShadeApi {
  set: (key: object, specs: ShadeSpec[]) => void
  remove: (key: object) => void
}

export interface ShadeStore {
  api: ShadeApi
  /** all registered bands, in registration order */
  flat: ShadeSpec[]
  /** bumped on every change; the renderer keys its cached geometry on it */
  rev: number
}

/** Holds the bgcolor/fill bands that the WebGL pass draws behind the candles (no canvas of their own). */
export function createShadeStore(onChange: () => void): ShadeStore {
  const map = new Map<object, ShadeSpec[]>()
  const store: ShadeStore = {
    flat: [],
    rev: 0,
    api: {
      set(key, specs) {
        map.set(key, specs)
        bump()
      },
      remove(key) {
        if (map.delete(key)) bump()
      }
    }
  }
  function bump() {
    store.flat = [...map.values()].flat()
    store.rev++
    onChange()
  }
  return store
}

export const ShadeContext = createContext<ShadeApi | null>(null)

/** Registers bands with the enclosing ChartCanvas; memoise `specs`. */
export function useChartShades(specs: ShadeSpec[]): void {
  const api = useContext(ShadeContext)
  const [key] = useState(() => ({}))
  useLayoutEffect(() => {
    api?.set(key, specs)
  }, [api, key, specs])
  useLayoutEffect(() => () => api?.remove(key), [api, key])
}

/** '#rrggbb', '#rrggbbaa' or var(--x) to a plain colour plus alpha (defAlpha when none is given). */
export function splitColor(color: string, defAlpha: number): { color: string; alpha: number } {
  let c = color
  if (c.startsWith('var(')) {
    c = themeVar(c.slice(4, -1))
  }
  if (c.length === 9) return { color: c.slice(0, 7), alpha: parseInt(c.slice(7), 16) / 255 }
  return { color: c, alpha: defAlpha }
}
