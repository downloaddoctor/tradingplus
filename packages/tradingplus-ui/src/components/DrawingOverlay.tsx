import { COLOR } from '../state/tokens'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { chartTime, createProjection, fractionPrice, realTime } from '@tradingplus/chart-engine'
import type { Bar, Viewport } from '@tradingplus/chart-engine'
import { useStore, drawingId } from '../state/store'
import type { Drawing, DrawingPoint, ToolType } from '../state/store'
import { GuideBar } from './GuideBar'
import { DrawingToolbar } from './DrawingToolbar'
import { resolveStyle } from '../state/drawingStyle'
import { newDrawingLook } from '../state/store'
import { BIG, lsLevels, pointInPoly, distToSegment, buildGeometry } from './drawing/geometry'
import { paintTips } from './drawing/canvasNodes'
import { ScenePaint } from './SceneCanvas'
import { buildHandleDefs } from './drawing/handles'
import type { DragState, HDef, Px } from './drawing/types'
import { createDrawingPainter } from './drawing/paintDrawing'

const COLORS = [COLOR.accent, COLOR.warn, COLOR.up, COLOR.down, COLOR.purple]
const THREE_POINT_TOOLS: ReadonlySet<ToolType> = new Set(['channel'])

export function DrawingOverlay({ viewport, bars }: { bars: Bar[]; viewport: Viewport }) {
  const tool = useStore((s) => s.tool)
  const drawings = useStore((s) => s.drawings)
  const selectedId = useStore((s) => s.selectedId)
  const selectedIds = useStore((s) => s.selectedIds)
  const selectDrawing = useStore((s) => s.selectDrawing)
  const addDrawing = useStore((s) => s.addDrawing)
  const updateDrawing = useStore((s) => s.updateDrawing)
  const barSec =
    bars.length > 1 ? bars[bars.length - 1].time - bars[bars.length - 2].time || 60 : 60
  const removeDrawing = useStore((s) => s.removeDrawing)
  const setDrawingSettingsId = useStore((s) => s.setDrawingSettingsId)
  const lockAll = useStore((s) => s.lockAll)
  const handleBg = useStore((s) => s.canvasSettings.background)
  const magnetSet = useStore((s) => s.magnet)
  const ctrlDown = useStore((s) => s.ctrlDown)
  // Holding Ctrl suspends the magnet; it comes back on release.
  // Ctrl held flips the magnet: off becomes weak, weak/strong become off
  const magnet = ctrlDown ? (magnetSet === 'off' ? 'weak' : 'off') : magnetSet
  const setTool = useStore((s) => s.setTool)
  const undo = useStore((s) => s.undo)
  const redo = useStore((s) => s.redo)

  const wrapRef = useRef<HTMLDivElement>(null)
  const finishRef = useRef<() => void>(() => {})
  const dragPushedRef = useRef(false)
  const [box, setBox] = useState({ width: 0, height: 0 })
  const [draft, setDraft] = useState<DrawingPoint[]>([])
  const [preview, setPreview] = useState<DrawingPoint | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  // touch drawing: the crosshair being aimed (ref for handlers, state for the dot)
  const [aimPx, setAimPx] = useState<Px | null>(null)
  const aimRef = useRef<Px | null>(null)
  const aimDragRef = useRef<{ x: number; y: number; from: Px; moved: boolean } | null>(null)
  const coarse = window.matchMedia('(pointer: coarse)').matches
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [hoverHit, setHoverHit] = useState<{
    id: string
    kind: 'handle' | 'move'
    index: number
  } | null>(null)

  // Tell the chart crosshair when an existing drawing is being moved/resized (magnet applies then).
  const dragging = drag !== null
  // layout effect: the top canvas must exist in the same frame the dragged drawing leaves the scene layer
  useLayoutEffect(() => {
    useStore.setState({ drawingDrag: dragging })
    return () => useStore.setState({ drawingDrag: false })
  }, [dragging])

  const width = box.width
  const height = box.height
  const span = viewport.right - viewport.left || 1

  const proj = useMemo(() => createProjection(width, height, viewport), [width, height, viewport])

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    // flushSync: the drawings must re-project in the same frame as the resize, not one frame later
    const ro = new ResizeObserver(() => {
      const next = { width: el.clientWidth, height: el.clientHeight }
      flushSync(() =>
        setBox((prev) => (prev.width === next.width && prev.height === next.height ? prev : next))
      )
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // The overlay swallows wheel events over drawings and while a tool is active: replay them on the
  // chart canvas so zoom and pan behave exactly as on empty chart.
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const canvas = document
        .elementsFromPoint(e.clientX, e.clientY)
        .find((node) => node instanceof HTMLCanvasElement && !!node.dataset.renderer)
      canvas?.dispatchEvent(new WheelEvent('wheel', e))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // Reset a half-baked draft and commit any pending text edit when the tool changes.
  useEffect(() => {
    setDraft([])
    setPreview(null)
    aimDragRef.current = null
    const wrap = wrapRef.current
    if (coarse && wrap && tool !== 'cursor' && tool !== 'crosshair') {
      showAim({ x: wrap.clientWidth / 2, y: wrap.clientHeight / 2 })
    } else if (aimRef.current) showAim(null)
    if (editingId) {
      updateDrawing(editingId, (d) => ({ ...d, text: editText }))
      setEditingId(null)
    }
  }, [tool])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return
      if (useStore.getState().drawingSettingsId) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          e.preventDefault()
          redo()
        } else {
          e.preventDefault()
          undo()
        }
        return
      }
      if (e.key === 'Enter' && useStore.getState().tool === 'path') {
        e.preventDefault()
        finishRef.current()
        return
      }
      if (e.key === 'Escape') {
        setDraft([])
        setPreview(null)
        setEditingId(null)
        useStore.getState().setTool('cursor')
      } else if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        (e.key === 'Delete' || e.key === 'Backspace')
      ) {
        const st = useStore.getState()
        const ids = (
          st.selectedIds.length > 0 ? st.selectedIds : st.selectedId ? [st.selectedId] : []
        ).filter((id) => st.drawings.some((d) => d.id === id))
        if (ids.length > 0) st.removeDrawings(ids)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [removeDrawing, undo, redo])

  // Ctrl held = magnet suspended (store.ctrlDown, read by snapData and the chart crosshair).
  useEffect(() => {
    const set = (v: boolean) => {
      if (useStore.getState().ctrlDown !== v) useStore.setState({ ctrlDown: v })
    }
    const onKeyMod = (e: KeyboardEvent) => set(e.ctrlKey || e.metaKey)
    const onBlur = () => set(false)
    window.addEventListener('keydown', onKeyMod)
    window.addEventListener('keyup', onKeyMod)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyMod)
      window.removeEventListener('keyup', onKeyMod)
      window.removeEventListener('blur', onBlur)
      set(false)
    }
  }, [])

  const toPx = (p: DrawingPoint): Px => ({ x: proj.x(chartTime(p.time)), y: proj.y(p.price) })

  const toData = (x: number, y: number): DrawingPoint | null => {
    if (width <= 0 || height <= 0) return null
    return {
      time: realTime(viewport.left + (x / width) * span),
      price: fractionPrice(viewport, 1 - y / height)
    }
  }

  // Magnet: snap to the nearest bar open/high/low/close. Weak snaps only within ~14px;
  // strong always snaps to the nearest bar and OHLC level.
  const snapData = (x: number, y: number): DrawingPoint | null => {
    const raw = toData(x, y)
    if (!raw || magnet === 'off' || bars.length === 0) return raw
    const last = bars[bars.length - 1]
    const step = bars.length > 1 ? last.time - bars[bars.length - 2].time : 0
    if (step > 0 && chartTime(raw.time) > last.time + step / 2) {
      // future area: no candles to attract to, so snap time to the next bar slots (price stays free)
      const slot = last.time + Math.round((chartTime(raw.time) - last.time) / step) * step
      if (magnet === 'weak' && Math.abs(proj.x(slot) - x) > 14) return raw
      return { time: realTime(slot), price: raw.price }
    }
    let lo = 0
    let hi = bars.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (bars[mid].time < chartTime(raw.time)) lo = mid + 1
      else hi = mid
    }
    if (lo > 0 && chartTime(raw.time) - bars[lo - 1].time < bars[lo].time - chartTime(raw.time))
      lo--
    const b = bars[lo]
    const bx = proj.x(b.time)
    let bestPrice = b.close
    let bestDy = Infinity
    for (const pr of [b.open, b.high, b.low, b.close]) {
      const dyp = Math.abs(proj.y(pr) - y)
      if (dyp < bestDy) {
        bestDy = dyp
        bestPrice = pr
      }
    }
    if (magnet === 'weak' && Math.hypot(bx - x, bestDy) > 14) return raw
    return { time: b.rt ?? b.time, price: bestPrice }
  }

  // Track the pointer so the preview can be re-snapped when Ctrl or the magnet changes without a mouse move.
  const lastPtrRef = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const wrap = wrapRef.current
      if (!wrap) return
      const r = wrap.getBoundingClientRect()
      lastPtrRef.current = { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    window.addEventListener('pointermove', onMove)
    return () => window.removeEventListener('pointermove', onMove)
  }, [])
  useEffect(() => {
    const p = aimRef.current ?? lastPtrRef.current
    if (p && draft.length > 0) setPreview(snapData(p.x, p.y))
  }, [magnet])

  const getXY = (e: { clientX: number; clientY: number }) => {
    const rect = wrapRef.current?.getBoundingClientRect() ?? { left: 0, top: 0 }
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  // Handles per drawing: circles = corners, squares = edge midpoints (resize one side).
  // Rect and channel get that layout; other tools get one rounded square per point.
  const handleDefs = (d: Drawing): HDef[] => buildHandleDefs(d, toPx, toData)

  const hitTest = (x: number, y: number, includeLocked = false) => {
    for (let di = drawings.length - 1; di >= 0; di--) {
      const d = drawings[di]
      if (d.visible === false || ((d.locked || lockAll) && !includeLocked)) continue
      if (d.points.length === 0) continue
      const px = d.points.map(toPx)

      const hs = handleDefs(d)
      for (let i = 0; i < hs.length; i++) {
        if (Math.hypot(hs[i].x - x, hs[i].y - y) <= 18) {
          return { id: d.id, kind: 'handle' as const, index: i }
        }
      }

      if ((d.tool === 'dateprice' || d.tool === 'long' || d.tool === 'short') && px.length >= 2) {
        const a = px[0]
        const b = px[1]
        const isLs = d.tool === 'long' || d.tool === 'short'
        const ls = isLs ? lsLevels(d.tool, a.y, b.y, px[2]?.y) : null
        const by = ls ? ls.tgt : b.y
        const sy = ls ? ls.stp : b.y
        const hExt = resolveStyle(d).extend
        const xMin = hExt === 'left' || hExt === 'both' ? -BIG : Math.min(a.x, b.x)
        const xMax = hExt === 'right' || hExt === 'both' ? width + BIG : Math.max(a.x, b.x)
        if (x >= xMin && x <= xMax && y >= Math.min(a.y, by, sy) && y <= Math.max(a.y, by, sy)) {
          return { id: d.id, kind: 'move' as const, index: -1 }
        }
        continue
      }

      const hg = buildGeometry(d.tool, px, width, height, resolveStyle(d))
      for (const s of hg.segs) {
        if (distToSegment(x, y, s.x1, s.y1, s.x2, s.y2) <= 22) {
          return { id: d.id, kind: 'move' as const, index: -1 }
        }
      }
      for (const f of hg.fills) {
        if (d.tool !== 'rect' && d.tool !== 'channel' && pointInPoly(x, y, f.pts)) {
          return { id: d.id, kind: 'move' as const, index: -1 }
        }
      }
    }
    return null
  }

  // Cursor mode: the overlay is click-through until the pointer is over a drawing (no SVG hit shapes needed).
  const hitRef = useRef(hitTest)
  hitRef.current = hitTest
  useEffect(() => {
    if (!(tool === 'cursor' || tool === 'crosshair') || drag) return
    const onMove = (e: PointerEvent) => {
      const wrap = wrapRef.current
      if (!wrap) return
      const r = wrap.getBoundingClientRect()
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      const h = x < 0 || y < 0 || x > r.width || y > r.height ? null : hitRef.current(x, y, true)
      setHoverHit((prev) =>
        prev?.id === h?.id && prev?.kind === h?.kind && prev?.index === h?.index ? prev : h
      )
    }
    window.addEventListener('pointermove', onMove)
    return () => window.removeEventListener('pointermove', onMove)
  }, [tool, drag])

  // Touch has no hover, so the overlay is still click-through when a finger lands on a drawing:
  // claim that press here, before it reaches the chart canvas and starts a pan.
  const hitLayerRef = useRef<HTMLDivElement>(null)
  const downRef = useRef<(e: ReactPointerEvent<HTMLDivElement>) => void>(() => {})
  useEffect(() => {
    if (!(tool === 'cursor' || tool === 'crosshair')) return
    const onDown = (e: PointerEvent) => {
      const wrap = wrapRef.current
      const layer = hitLayerRef.current
      if (!wrap || !layer || e.pointerType !== 'touch' || !e.isPrimary) return
      if (!(e.target instanceof HTMLCanvasElement)) return
      const r = wrap.getBoundingClientRect()
      if (!hitRef.current(e.clientX - r.left, e.clientY - r.top, true)) return
      e.stopPropagation()
      downRef.current({
        clientX: e.clientX,
        clientY: e.clientY,
        button: e.button,
        pointerId: e.pointerId,
        currentTarget: layer,
        preventDefault: () => e.preventDefault()
      } as unknown as ReactPointerEvent<HTMLDivElement>)
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [tool])

  const commitDraft = (final: DrawingPoint) => {
    if (draft.length === 0) return
    setEditingId(null)
    const newPoints = THREE_POINT_TOOLS.has(tool)
      ? [draft[0], draft[1] ?? final, final]
      : [draft[0], final]
    setDraft([])
    setPreview(null)
    addDrawing({
      id: drawingId(),
      tool,
      points: newPoints,
      color: COLORS[drawings.length % COLORS.length]
    })
    setTool('cursor')
  }

  const placePoint = (point: DrawingPoint) => {
    if (tool === 'hline' || tool === 'vline') {
      const color = COLORS[drawings.length % COLORS.length]
      addDrawing({ id: drawingId(), tool, points: [point], color })
      setTool('cursor')
      return
    }
    const need = THREE_POINT_TOOLS.has(tool) ? 3 : 2
    if (tool !== 'path' && draft.length + 1 >= need) {
      commitDraft(point)
      return
    }
    setDraft([...draft, point])
    setPreview(point)
  }

  // Moves the touch aim point and the chart crosshair with it (null hides both).
  const showAim = (p: Px | null) => {
    aimRef.current = p
    setAimPx(p)
    const r = wrapRef.current?.getBoundingClientRect()
    const detail = p && r ? { x: r.left + p.x, y: r.top + p.y } : null
    window.dispatchEvent(new CustomEvent('tradingplus:aim', { detail }))
  }

  const cancelDrawing = () => {
    setDraft([])
    setPreview(null)
    setEditingId(null)
    setTool('cursor')
  }

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const { x, y } = getXY(e)
    const raw = toData(x, y)
    if (!raw) return
    const data = raw

    // Right button never places a point; the context menu handler cancels the tool.
    if (e.button === 2 && tool !== 'cursor' && tool !== 'crosshair') return

    if (editingId) {
      updateDrawing(editingId, (d) => ({ ...d, text: editText }))
      setEditingId(null)
    }

    if (tool !== 'cursor' && tool !== 'crosshair') {
      e.preventDefault()
      if (e.pointerType === 'touch') {
        // a drag moves the crosshair from where it is, a tap places the point under it
        if (!e.isPrimary) return
        e.currentTarget.setPointerCapture(e.pointerId)
        const from = aimRef.current ?? { x, y }
        if (!aimRef.current) showAim(from)
        aimDragRef.current = { x, y, from, moved: false }
        return
      }
      e.currentTarget.setPointerCapture(e.pointerId)
      placePoint(snapData(x, y) ?? raw)
      return
    }

    const hit = hitTest(x, y, true)
    if (hit) {
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      const st0 = useStore.getState()
      const inGroup = st0.selectedIds.length > 1 && st0.selectedIds.includes(hit.id)
      if (!inGroup) selectDrawing(hit.id)
      const d = drawings.find((dd) => dd.id === hit.id)
      if (d && !d.locked && !lockAll) {
        setDrag({
          type: inGroup ? 'move' : hit.kind,
          id: hit.id,
          index: hit.index,
          startXY: { x, y },
          points: d.points.map((p) => ({ ...p })),
          startPoint: data,
          group: inGroup
            ? drawings
                .filter((dd) => st0.selectedIds.includes(dd.id) && !dd.locked)
                .map((dd) => ({ id: dd.id, points: dd.points.map((p) => ({ ...p })) }))
            : undefined
        })
      }
      return
    }
    selectDrawing(null)
  }

  downRef.current = handlePointerDown

  const finishPath = () => {
    let pts = draft
    if (pts.length >= 2) {
      const a = toPx(pts[pts.length - 1])
      const b = toPx(pts[pts.length - 2])
      if (Math.hypot(a.x - b.x, a.y - b.y) < 4) pts = pts.slice(0, -1)
    }
    setDraft([])
    setPreview(null)
    if (pts.length >= 2) {
      addDrawing({
        id: drawingId(),
        tool: 'path',
        points: pts,
        color: COLORS[drawings.length % COLORS.length]
      })
    }
    setTool('cursor')
  }
  finishRef.current = finishPath

  const handleDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (tool === 'path') {
      // touch finishes with the Done button: two quick taps must not end the path
      if (!aimRef.current) finishPath()
      return
    }
    if (tool !== 'cursor' && tool !== 'crosshair') return
    const { x, y } = getXY(e)
    const hit = hitTest(x, y, true)
    if (hit) {
      selectDrawing(hit.id)
      setDrawingSettingsId(hit.id)
    }
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const { x, y } = getXY(e)

    if (tool !== 'cursor' && tool !== 'crosshair') {
      if (e.pointerType !== 'touch') {
        if (draft.length > 0) setPreview(snapData(x, y))
        return
      }
      const press = aimDragRef.current
      if (!press || !e.isPrimary) return
      const dx = x - press.x
      const dy = y - press.y
      if (!press.moved && Math.hypot(dx, dy) < 8) return
      press.moved = true
      const next = {
        x: Math.min(width, Math.max(0, press.from.x + dx)),
        y: Math.min(height, Math.max(0, press.from.y + dy))
      }
      showAim(next)
      if (draft.length > 0) setPreview(snapData(next.x, next.y))
      return
    }

    if (!drag) {
      const h = hitTest(x, y, true)
      setHoverHit((prev) =>
        prev?.id === h?.id && prev?.kind === h?.kind && prev?.index === h?.index ? prev : h
      )
      return
    }

    const data = toData(x, y)
    if (!data) return

    if (!dragPushedRef.current) {
      dragPushedRef.current = true
      useStore.setState((s) => ({ past: [...s.past.slice(-49), s.drawings], future: [] }))
    }
    const dx = chartTime(data.time) - chartTime(drag.startPoint.time)
    const dy = data.price - drag.startPoint.price
    if (drag.group) {
      for (const g of drag.group) {
        const moved = g.points.map((p) => ({
          time: realTime(chartTime(p.time) + dx),
          price: p.price + dy
        }))
        updateDrawing(g.id, (d) => ({ ...d, points: moved }))
      }
      return
    }
    const td = drawings.find((d) => d.id === drag.id)

    let next: DrawingPoint[]
    if (drag.type === 'handle') {
      next = td
        ? (handleDefs(td)[drag.index]?.apply(drag.points, snapData(x, y) ?? data) ?? drag.points)
        : drag.points
    } else if (td?.tool === 'hline') {
      next = drag.points.map((p) => ({ ...p, price: (snapData(x, y) ?? data).price }))
    } else if (td?.tool === 'vline') {
      next = drag.points.map((p) => ({ ...p, time: (snapData(x, y) ?? data).time }))
    } else {
      next = drag.points.map((p) => ({
        time: realTime(chartTime(p.time) + dx),
        price: p.price + dy
      }))
    }
    updateDrawing(drag.id, (d) => ({ ...d, points: next }))
  }

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    if (e.pointerType === 'touch' && e.isPrimary) {
      const press = aimDragRef.current
      const aim = aimRef.current
      aimDragRef.current = null
      if (press && !press.moved && aim) {
        const p = snapData(aim.x, aim.y)
        if (p) placePoint(p)
      }
    }
    dragPushedRef.current = false
    setDrag(null)
  }

  const geoOf = (
    kind: ToolType,
    pts: Px[],
    st: ReturnType<typeof resolveStyle>,
    selected: boolean
  ) =>
    buildGeometry(
      kind,
      pts,
      width,
      height,
      st,
      (y) => fractionPrice(viewport, 1 - y / height),
      (x) => viewport.left + (x / (width || 1)) * (viewport.right - viewport.left),
      barSec,
      selected
    )

  const { paintShapes, paintDrawing, paintHandles } = createDrawingPainter({
    bars,
    viewport,
    width,
    height,
    selectedId,
    selectedIds,
    lockAll,
    handleBg,
    toPx,
    handleDefs,
    geoOf
  })

  const paintPreview = (ctx: CanvasRenderingContext2D) => {
    if (draft.length === 0 || !preview) return
    const look = newDrawingLook(useStore.getState(), tool, COLORS[drawings.length % COLORS.length])
    const geo = geoOf(tool, [...draft, preview].map(toPx), look.style, true)
    paintShapes(ctx, geo, look.style, look.color, look.style.width)
    paintTips(ctx, geo.tips)
  }

  const paintList = (ctx: CanvasRenderingContext2D, list: Drawing[]) => {
    for (const d of list) {
      ctx.save()
      paintDrawing(ctx, d)
      paintHandles(ctx, d)
      ctx.restore()
    }
  }

  // While dragging, only the moved drawings repaint (top layer); the rest stay on the scene layer.
  const draggedIds = drag ? new Set(drag.group ? drag.group.map((g) => g.id) : [drag.id]) : null

  const paintAll = (ctx: CanvasRenderingContext2D) => {
    if (width <= 0 || height <= 0) return
    paintList(
      ctx,
      draggedIds ? visibleDrawings.filter((d) => !draggedIds.has(d.id)) : visibleDrawings
    )
    paintPreview(ctx)
  }

  const paintDragged = (ctx: CanvasRenderingContext2D) => {
    if (width <= 0 || height <= 0 || !draggedIds) return
    paintList(
      ctx,
      visibleDrawings.filter((d) => draggedIds.has(d.id))
    )
  }

  const hideAll = useStore((s) => s.hideAll)
  const visibleDrawings = hideAll ? [] : drawings.filter((d) => d.visible !== false)
  const cursorActive = tool === 'cursor' || tool === 'crosshair'
  const drawingMode = !cursorActive
  const cursorFor = (id: string, kind: 'handle' | 'move', index: number): string => {
    const d = drawings.find((dd) => dd.id === id)
    if (!d) return 'default'
    if (d.locked || lockAll) return 'pointer'
    if (kind === 'move') {
      return d.tool === 'hline' ? 'ns-resize' : d.tool === 'vline' ? 'ew-resize' : 'pointer'
    }
    const h = handleDefs(d)[index]
    if (!h) return 'default'
    if (h.shape === 'square') {
      // long / short: the square on the right edge only moves sideways
      if ((d.tool === 'long' || d.tool === 'short') && index === 2) return 'ew-resize'
      return d.tool === 'rect' && index >= 6 ? 'ew-resize' : 'ns-resize'
    }
    if (d.tool === 'rect' && d.points.length >= 2) {
      const [a, b] = d.points.map(toPx)
      const left = h.x < (a.x + b.x) / 2
      const top = h.y < (a.y + b.y) / 2
      return left === top ? 'nwse-resize' : 'nesw-resize'
    }
    return 'grab'
  }
  const overlayCursor = drawingMode
    ? 'crosshair'
    : drag
      ? drag.type === 'move'
        ? 'grabbing'
        : cursorFor(drag.id, 'handle', drag.index)
      : hoverHit
        ? cursorFor(hoverHit.id, hoverHit.kind, hoverHit.index)
        : 'default'
  const aimPoint = drawingMode && aimPx ? snapData(aimPx.x, aimPx.y) : null
  const aimDot = aimPoint ? toPx(aimPoint) : null
  const stepName = ['first', 'second', 'third'][draft.length]
  const verb = coarse ? 'Tap' : 'Click'
  const stepText =
    tool === 'path' && draft.length > 0
      ? verb + ' to set next point'
      : verb + ' to set ' + stepName + ' point'
  const stepTotal = tool === 'hline' || tool === 'vline' ? 1 : THREE_POINT_TOOLS.has(tool) ? 3 : 2
  const editingDrawing = editingId ? drawings.find((d) => d.id === editingId) : null
  const editPos = editingDrawing ? toPx(editingDrawing.points[0]) : { x: 0, y: 0 }
  const selectedDrawing = selectedId ? drawings.find((d) => d.id === selectedId) : null
  // Fixed like the favorites bar: top-centre, just under it; never follows the drawing.
  const tbPos = { x: width / 2, y: 52 }

  return (
    <div
      ref={wrapRef}
      className="absolute inset-0"
      style={{ pointerEvents: drawingMode || drag || hoverHit ? 'auto' : 'none' }}
    >
      <ScenePaint z={50} paint={paintAll} />
      <ScenePaint z={0} paint={paintDragged} layer="top" />
      <div
        ref={hitLayerRef}
        className="absolute inset-0 touch-none select-none"
        style={{ cursor: overlayCursor }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          aimDragRef.current = null
        }}
        onDoubleClick={handleDoubleClick}
        onContextMenu={(e) => {
          if (tool === 'cursor' || tool === 'crosshair') return
          // Right click while drawing = Esc. A long press on touch also lands here: ignore it.
          e.preventDefault()
          if (!aimRef.current) cancelDrawing()
        }}
      />

      {cursorActive &&
        drag === null &&
        selectedIds.length <= 1 &&
        selectedDrawing &&
        selectedDrawing.visible !== false &&
        selectedDrawing.points.length > 0 && (
          <DrawingToolbar key={selectedDrawing.id} d={selectedDrawing} x={tbPos.x} y={tbPos.y} />
        )}

      {editingDrawing && (
        <input
          autoFocus
          value={editText}
          onChange={(e) => setEditText(e.target.value)}
          onBlur={() => {
            if (editingId) updateDrawing(editingId, (d) => ({ ...d, text: editText }))
            setEditingId(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (editingId) updateDrawing(editingId, (d) => ({ ...d, text: editText }))
              setEditingId(null)
            }
            if (e.key === 'Escape') setEditingId(null)
          }}
          className="absolute z-[var(--z-chart-base)] w-40 rounded-md border border-accent bg-bg px-2 py-1 text-xs text-fg outline-none"
          style={{
            left: editPos.x,
            top: editPos.y,
            transform: 'translateY(-50%)',
            pointerEvents: 'auto'
          }}
        />
      )}

      {aimDot && (
        <div
          className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent"
          style={{ left: aimDot.x, top: aimDot.y }}
        />
      )}

      {drawingMode && (
        <GuideBar
          chip={tool === 'path' ? String(draft.length + 1) : draft.length + 1 + ' of ' + stepTotal}
          text={stepText}
          onCancel={cancelDrawing}
          cancelLabel="Cancel drawing"
        >
          {tool === 'path' && draft.length >= 2 && (
            <button
              type="button"
              className="rounded-lg border border-accent px-2.5 py-1.5"
              onClick={finishPath}
            >
              Done
            </button>
          )}
        </GuideBar>
      )}
    </div>
  )
}
