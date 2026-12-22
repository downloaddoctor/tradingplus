import type { FillUi, TradeUi } from '../state/store'
import type { InputDef } from '@tradingplus/lang'

export interface ScriptResult {
  ok: boolean
  output?: string[]
  hlines?: number[]
  bgcolors?: { bar: number; color: string }[]
  fills?: FillUi[]
  alerts?: { bar: number; title: string }[]
  trades?: TradeUi[]
  openPos?: { id: string; dir: number; qty: number; entryBar: number; entryPrice: number } | null
  shapes?: { bar: number; color: string; loc: string; y?: number; shape: string }[]
  draws?: Array<Record<string, unknown>>
  overlay?: boolean
  series?: { title: string; color: string; width?: number; values: number[]; colors?: string[] }[]
  inputs?: InputDef[]
  error?: string
}

// Backfill runs execute only the new older chunk plus this many already-known bars (warm-up for
// ta.* state); everything after the warm-up is reused from the previous result.
export const PARTIAL_WARMUP = 500

// Scripts whose output depends on state carried across bars (var accumulators, cumulative ta.*, arrays/objects, plot offset) cannot be stitched at the seam, so they always get a full run.
export const STATEFUL_RE =
  /\bvar\b|ta\.(cum|obv|vwap|valuewhen|barssince|sar)\b|\barray\.|\.new\(|\boffset\s*=/

function mergeArr<T>(
  head: ArrayLike<T> | undefined,
  tail: ArrayLike<T> | undefined,
  cut: number,
  w: number
): T[] {
  const tailLen = tail ? Math.max(0, tail.length - w) : 0
  const out: T[] = new Array(cut + tailLen)
  for (let i = 0; i < cut; i++) out[i] = head?.[i] as T
  if (tail) for (let i = w; i < tail.length; i++) out[cut + i - w] = tail[i]
  return out
}

// Stitch a chunk run (bars 0..k+w of the new data) onto the previous full result.
// Returns null when the result cannot be stitched safely (caller falls back to a full run).
export function mergePartial(
  prev: ScriptResult,
  nw: ScriptResult,
  k: number,
  w: number
): ScriptResult | null {
  if (!nw.ok || (nw.draws?.length ?? 0) > 0 || (nw.trades?.length ?? 0) > 0) return null
  const ps = prev.series ?? []
  const ns = nw.series ?? []
  if (ps.length !== ns.length) return null
  if (ns.some((s) => s.values.length !== k + w) || ps.some((s) => s.values.length < w)) return null
  const cut = k + w
  const shift = <T extends { bar: number }>(a: T[] | undefined, b: T[] | undefined): T[] => [
    ...(b ?? []).filter((x) => x.bar < cut),
    ...(a ?? []).filter((x) => x.bar >= w).map((x) => ({ ...x, bar: x.bar + k }))
  ]
  const series = ps.map((p, i) => ({
    ...p,
    values: mergeArr(ns[i].values, p.values, cut, w),
    colors: p.colors || ns[i].colors ? mergeArr(ns[i].colors, p.colors, cut, w) : undefined
  }))
  const fills = (prev.fills ?? []).map((f) => {
    const nf = (nw.fills ?? []).find((x) => x.a === f.a && x.b === f.b)
    return {
      ...f,
      colors: f.colors || nf?.colors ? mergeArr(nf?.colors, f.colors, cut, w) : undefined,
      shown: f.shown || nf?.shown ? mergeArr(nf?.shown, f.shown, cut, w) : undefined
    }
  })
  return {
    ...prev,
    ok: true,
    output: nw.output,
    series,
    fills,
    shapes: shift(prev.shapes, nw.shapes),
    alerts: shift(prev.alerts, nw.alerts),
    bgcolors: shift(prev.bgcolors, nw.bgcolors)
  }
}
