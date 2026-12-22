import type { Drawing, DrawingPoint } from '../../state/store'
import { lsLevels } from './geometry'
import type { HDef, Px } from './types'

// Handles per drawing: circles = corners, squares = edge midpoints (resize one side).
// Rect and channel get that layout; other tools get one rounded square per point.
export function buildHandleDefs(
  d: Drawing,
  toPx: (p: DrawingPoint) => Px,
  toData: (x: number, y: number) => DrawingPoint | null
): HDef[] {
  const pts = d.points
  const px = pts.map(toPx)
  if ((d.tool === 'long' || d.tool === 'short') && pts.length >= 2) {
    const xl = Math.min(px[0].x, px[1].x)
    const xr = Math.max(px[0].x, px[1].x)
    const ent = px[0].y
    const { tgt, stp } = lsLevels(d.tool, ent, px[1].y, px[2]?.y)
    const side = (s: DrawingPoint[], left: boolean, t: number): DrawingPoint[] => {
      const li = s[0].time <= s[1].time ? 0 : 1
      const i = left ? li : 1 - li
      const out = [...s]
      out[i] = { ...out[i], time: t }
      return out
    }
    return [
      {
        x: xl,
        y: tgt,
        shape: 'square',
        apply: (s, q) => {
          const o = side(s, true, q.time)
          o[1] = { ...o[1], price: q.price }
          return o
        }
      },
      {
        x: xl,
        y: ent,
        shape: 'circle',
        apply: (s, q) => {
          const o = side(s, true, q.time)
          o[0] = { ...o[0], price: q.price }
          return o
        }
      },
      { x: xr, y: ent, shape: 'square', apply: (s, q) => side(s, false, q.time) },
      {
        x: xl,
        y: stp,
        shape: 'square',
        apply: (s, q) => {
          const o = side(s, true, q.time)
          o[2] = { time: o[0].time, price: q.price }
          return o
        }
      }
    ]
  }
  if (d.tool === 'dateprice' && pts.length >= 2) {
    return [
      {
        x: px[0].x,
        y: px[0].y,
        shape: 'circle',
        apply: (s, q) => [{ ...s[0], time: q.time, price: q.price }, s[1]]
      },
      {
        x: px[1].x,
        y: px[1].y,
        shape: 'circle',
        apply: (s, q) => [s[0], { ...s[1], time: q.time, price: q.price }]
      }
    ]
  }
  if ((d.tool === 'rect' || d.tool === 'long' || d.tool === 'short') && pts.length >= 2) {
    const [pa, pb] = px
    const xm = (pa.x + pb.x) / 2
    return [
      {
        x: pa.x,
        y: pa.y,
        shape: 'circle',
        apply: (s, q) => [{ ...s[0], time: q.time, price: q.price }, s[1]]
      },
      {
        x: pb.x,
        y: pa.y,
        shape: 'circle',
        apply: (s, q) => [
          { ...s[0], price: q.price },
          { ...s[1], time: q.time }
        ]
      },
      {
        x: pb.x,
        y: pb.y,
        shape: 'circle',
        apply: (s, q) => [s[0], { ...s[1], time: q.time, price: q.price }]
      },
      {
        x: pa.x,
        y: pb.y,
        shape: 'circle',
        apply: (s, q) => [
          { ...s[0], time: q.time },
          { ...s[1], price: q.price }
        ]
      },
      {
        x: xm,
        y: Math.min(pa.y, pb.y),
        shape: 'square',
        apply: (s, q) =>
          s[0].price >= s[1].price
            ? [{ ...s[0], price: q.price }, s[1]]
            : [s[0], { ...s[1], price: q.price }]
      },
      {
        x: xm,
        y: Math.max(pa.y, pb.y),
        shape: 'square',
        apply: (s, q) =>
          s[0].price < s[1].price
            ? [{ ...s[0], price: q.price }, s[1]]
            : [s[0], { ...s[1], price: q.price }]
      },
      {
        x: Math.min(pa.x, pb.x),
        y: (pa.y + pb.y) / 2,
        shape: 'square',
        apply: (s, q) =>
          s[0].time <= s[1].time
            ? [{ ...s[0], time: q.time }, s[1]]
            : [s[0], { ...s[1], time: q.time }]
      },
      {
        x: Math.max(pa.x, pb.x),
        y: (pa.y + pb.y) / 2,
        shape: 'square',
        apply: (s, q) =>
          s[0].time > s[1].time
            ? [{ ...s[0], time: q.time }, s[1]]
            : [s[0], { ...s[1], time: q.time }]
      }
    ]
  }
  if (d.tool === 'channel' && pts.length >= 3) {
    const [p0, p1] = px
    // Parallelogram in chart space: corners A,B = base line, C,D = A,B shifted vertically by v.
    const vOf = (sp: Px[]) => {
      const dx = sp[1].x - sp[0].x
      const yl =
        Math.abs(dx) < 1e-6 ? sp[0].y : sp[0].y + ((sp[1].y - sp[0].y) * (sp[2].x - sp[0].x)) / dx
      return sp[2].y - yl
    }
    const v = vOf(px)
    const rebuild = (s: DrawingPoint[], A: Px, B: Px, off: number): DrawingPoint[] => {
      const a = toData(A.x, A.y)
      const b = toData(B.x, B.y)
      const c = toData(A.x, A.y + off)
      return a && b && c
        ? [
            { ...s[0], ...a },
            { ...s[1], ...b },
            { ...s[2], ...c }
          ]
        : s
    }
    const baseYAt = (sp: Px[], x: number) => {
      const dx = sp[1].x - sp[0].x
      return Math.abs(dx) < 1e-6 ? sp[0].y : sp[0].y + ((sp[1].y - sp[0].y) * (x - sp[0].x)) / dx
    }
    const begin = (s: DrawingPoint[]) => {
      const sp = s.map(toPx)
      return { sp, off: vOf(sp) }
    }
    return [
      {
        x: p0.x,
        y: p0.y,
        shape: 'circle',
        apply: (s, q) => {
          const { sp, off } = begin(s)
          return rebuild(s, toPx(q), sp[1], off)
        }
      },
      {
        x: p1.x,
        y: p1.y,
        shape: 'circle',
        apply: (s, q) => {
          const { sp, off } = begin(s)
          return rebuild(s, sp[0], toPx(q), off)
        }
      },
      {
        x: p0.x,
        y: p0.y + v,
        shape: 'circle',
        apply: (s, q) => {
          const { sp, off } = begin(s)
          const Q = toPx(q)
          return rebuild(s, { x: Q.x, y: Q.y - off }, sp[1], off)
        }
      },
      {
        x: p1.x,
        y: p1.y + v,
        shape: 'circle',
        apply: (s, q) => {
          const { sp, off } = begin(s)
          const Q = toPx(q)
          return rebuild(s, sp[0], { x: Q.x, y: Q.y - off }, off)
        }
      },
      {
        x: (p0.x + p1.x) / 2,
        y: (p0.y + p1.y) / 2 + v,
        shape: 'square',
        apply: (s, q) => {
          const { sp } = begin(s)
          const Q = toPx(q)
          return rebuild(s, sp[0], sp[1], Q.y - baseYAt(sp, Q.x))
        }
      },
      {
        x: (p0.x + p1.x) / 2,
        y: (p0.y + p1.y) / 2,
        shape: 'square',
        apply: (s, q) => {
          const { sp, off } = begin(s)
          const Q = toPx(q)
          const dy = Q.y - baseYAt(sp, Q.x)
          return rebuild(
            s,
            { x: sp[0].x, y: sp[0].y + dy },
            { x: sp[1].x, y: sp[1].y + dy },
            off - dy
          )
        }
      }
    ]
  }
  return pts.map((_, i) => ({
    x: px[i].x,
    y: px[i].y,
    shape: d.tool === 'path' ? ('circle' as const) : ('rsquare' as const),
    apply: (s: DrawingPoint[], q: DrawingPoint) =>
      s.map((pp, j) => (j === i ? { ...pp, time: q.time, price: q.price } : pp))
  }))
}
