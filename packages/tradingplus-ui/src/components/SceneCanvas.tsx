import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react'
import type { ReactNode } from 'react'
import { useStore } from '../state/store'
import { currentFontStack, themeVar } from '../state/themeValues'

export type ScenePainter = (ctx: CanvasRenderingContext2D, width: number, height: number) => void
/**
 * Named rectangle of the canvas. 'plot' is the whole canvas until a SceneRegionEl named 'plot' is
 * mounted; every other region (axis strips, one plot and price strip per sub-pane) exists only
 * while a SceneRegionEl of that name is mounted, and its rectangle follows that element's layout.
 */
type SceneRegion = string
/** scene = repainted on pan/zoom/data; top = the dragged drawing, repainted on pointer move */
type SceneLayer = 'scene' | 'top'
export interface SceneOpts {
  region?: SceneRegion
  layer?: SceneLayer
}

interface Entry {
  z: number
  paint: ScenePainter
  region: SceneRegion
  layer: SceneLayer
}

interface Scene {
  set: (key: object, z: number, paint: ScenePainter, region: SceneRegion, layer: SceneLayer) => void
  remove: (key: object) => void
  setRegion: (name: string, el: HTMLElement | null) => void
}

const SceneContext = createContext<Scene | null>(null)

function createScene() {
  const painters = new Map<object, Entry>()
  const canvases: Record<SceneLayer, HTMLCanvasElement | null> = { scene: null, top: null }
  const dirty = new Set<SceneLayer>()
  const regionEls = new Map<string, HTMLElement>()
  let hasTop = false
  let queued = false
  let ro: ResizeObserver | null = null

  const layerOf = (e: Entry): SceneLayer => (hasTop ? e.layer : 'scene')

  // Region rectangles are read from the DOM at paint time, so they always match the layout.
  const rectOf = (region: SceneRegion, canvas: HTMLCanvasElement, W: number, H: number) => {
    const el = regionEls.get(region)
    if (!el) return region === 'plot' ? { x: 0, y: 0, w: W, h: H } : null
    const a = el.getBoundingClientRect()
    const c = canvas.getBoundingClientRect()
    return {
      x: Math.round(a.left - c.left),
      y: Math.round(a.top - c.top),
      w: Math.round(a.width),
      h: Math.round(a.height)
    }
  }

  const flushLayer = (layer: SceneLayer) => {
    const canvas = canvases[layer]
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    const dpr = window.devicePixelRatio || 1
    const w = Math.round(width * dpr)
    const h = Math.round(height * dpr)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)
    if (width < 1 || height < 1) return
    const list = [...painters.values()]
      .filter((p) => layerOf(p) === layer)
      .sort((a, b) => a.z - b.z)
    for (const p of list) {
      const r = rectOf(p.region, canvas, width, height)
      if (!r || r.w < 1 || r.h < 1) continue
      ctx.save()
      ctx.beginPath()
      ctx.rect(r.x, r.y, r.w, r.h)
      ctx.clip()
      ctx.translate(r.x, r.y)
      p.paint(ctx, r.w, r.h)
      ctx.restore()
    }
  }

  const flush = () => {
    queued = false
    const layers = [...dirty]
    dirty.clear()
    for (const l of layers) flushLayer(l)
  }
  // a microtask runs after every painter of one React commit registered, still before the browser paints
  const invalidate = (layer?: SceneLayer) => {
    if (layer) dirty.add(layer)
    else {
      dirty.add('scene')
      dirty.add('top')
    }
    if (queued) return
    queued = true
    queueMicrotask(flush)
  }
  if (typeof ResizeObserver !== 'undefined') ro = new ResizeObserver(() => invalidate())

  return {
    invalidate,
    attach: (layer: SceneLayer, el: HTMLCanvasElement | null) => {
      canvases[layer] = el
    },
    layout: (top: boolean) => {
      hasTop = top
      invalidate()
    },
    setRegion: (name: string, el: HTMLElement | null) => {
      const prev = regionEls.get(name)
      if (prev) ro?.unobserve(prev)
      if (el) {
        regionEls.set(name, el)
        ro?.observe(el)
      } else regionEls.delete(name)
      invalidate()
    },
    destroy: () => ro?.disconnect(),
    set: (key: object, z: number, paint: ScenePainter, region: SceneRegion, layer: SceneLayer) => {
      const e: Entry = { z, paint, region, layer }
      const prev = painters.get(key)
      painters.set(key, e)
      if (prev) invalidate(layerOf(prev))
      invalidate(layerOf(e))
    },
    remove: (key: object) => {
      const prev = painters.get(key)
      if (!prev) return
      painters.delete(key)
      invalidate(layerOf(prev))
    }
  }
}

interface SceneCanvasProps {
  children?: ReactNode
  /** add the separate top canvas (the dragged object); mount it only while dragging */
  top?: boolean
  /** mark the scene canvas as the one screenshots composite */
  host?: boolean
  className?: string
}

/**
 * Shared 2D canvas; children register painters with useScenePaint.
 * Painters draw into named regions (see SceneRegion); with top a second canvas holds the fast-changing layer.
 */
export function SceneCanvas({
  children,
  top = false,
  host = false,
  className = ''
}: SceneCanvasProps) {
  const [scene] = useState(createScene)
  const ref = useRef<HTMLCanvasElement>(null)
  const topRef = useRef<HTMLCanvasElement>(null)
  const theme = useStore((s) => s.theme)
  const accent = useStore((s) => s.accentStyle)

  useLayoutEffect(() => {
    scene.layout(top)
  }, [scene, top])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    scene.attach('scene', el)
    scene.attach('top', topRef.current)
    const ro = new ResizeObserver(() => scene.invalidate())
    ro.observe(el)
    return () => {
      ro.disconnect()
      scene.attach('scene', null)
      scene.attach('top', null)
    }
  }, [scene, top])

  useEffect(() => () => scene.destroy(), [scene])

  // theme colours are CSS variables: repaint after they are applied
  useEffect(() => {
    scene.invalidate()
  }, [scene, theme, accent])

  const cls = 'pointer-events-none absolute inset-0 h-full w-full ' + className
  return (
    <SceneContext.Provider value={scene}>
      <canvas
        ref={ref}
        className={cls}
        data-layer="scene"
        data-scene-host={host ? '' : undefined}
        aria-hidden="true"
      />
      {top && <canvas ref={topRef} className={cls} data-layer="top" aria-hidden="true" />}
      {children}
    </SceneContext.Provider>
  )
}

/** Invisible element that defines the named region: the rectangle it occupies on screen. Give it absolute positioning inside the area to paint. */
export function SceneRegionEl({ name, className }: { name: string; className?: string }) {
  const scene = useContext(SceneContext)
  const ref = useCallback((el: HTMLDivElement | null) => scene?.setRegion(name, el), [scene, name])
  return <div ref={ref} aria-hidden="true" className={className} />
}

/** Registers a painter on the scene canvas; lower z is painted first. Memoise `paint`. */
export function useScenePaint(z: number, paint: ScenePainter, opts?: SceneOpts): void {
  const scene = useContext(SceneContext)
  const [key] = useState(() => ({}))
  const region = opts?.region ?? 'plot'
  const layer = opts?.layer ?? 'scene'
  useLayoutEffect(() => {
    scene?.set(key, z, paint, region, layer)
  }, [scene, key, z, paint, region, layer])
  useLayoutEffect(() => () => scene?.remove(key), [scene, key])
}

/** Component form of useScenePaint. */
export function ScenePaint({
  z,
  paint,
  region,
  layer
}: { z: number; paint: ScenePainter } & SceneOpts) {
  useScenePaint(z, paint, { region, layer })
  return null
}

/** Canvas cannot read 'var(--x)': resolve it against the canvas element. */
export function cssColor(_ctx: CanvasRenderingContext2D, color: string): string {
  if (!color.startsWith('var(')) return color
  return themeVar(color.slice(4, -1))
}

/** Font family of the scene canvas: the app font stack kept by themeFonts.ts, no style recalc. */
export function canvasFamily(_ctx?: CanvasRenderingContext2D): string {
  return currentFontStack()
}
