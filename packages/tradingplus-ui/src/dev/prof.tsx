import { Profiler, type ComponentType } from 'react'

type Acc = Record<string, { n: number; sum: number; max: number }>
const BENCH =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('bench') === '1'

function profStats(): Acc {
  return ((window as unknown as { __prof?: Acc }).__prof ??= {})
}

/** Bench only: records a named number (last value wins) into the bench result 'notes'. */
export function profNote(key: string, value: number): void {
  if (!BENCH) return
  const w = window as unknown as { __profNotes?: Record<string, number> }
  ;(w.__profNotes ??= {})[key] = value
}

const starts: Record<string, number> = {}

if (BENCH) {
  // Bench only: lets engine code (axisTicks) report phase timings without importing the UI package.
  ;(window as unknown as { __axp?: (n: string, ms: number) => void }).__axp = (n, ms) => {
    const e = (profStats()['ax:' + n] ??= { n: 0, sum: 0, max: 0 })
    e.n++
    e.sum += ms
    if (ms > e.max) e.max = ms
  }
}

/** Bench only: start of a timed span; profEnd(name) records it once (no-op when no span is open). */
export function profStart(name: string): void {
  if (BENCH) starts[name] = performance.now()
}

export function profEnd(name: string): void {
  if (!BENCH) return
  const t = starts[name]
  if (t === undefined) return
  delete starts[name]
  const d = performance.now() - t
  const e = (profStats()['memo:' + name] ??= { n: 0, sum: 0, max: 0 })
  e.n++
  e.sum += d
  if (d > e.max) e.max = d
}

/** Bench only (?bench=1): wraps a component in a React Profiler that accumulates render time per name. */
export function withProf<P extends object>(name: string, C: ComponentType<P>): ComponentType<P> {
  if (!BENCH) return C
  const W = (props: P) => (
    <Profiler
      id={name}
      onRender={(_id, _phase, ms) => {
        const s = profStats()
        const e = (s[name] ??= { n: 0, sum: 0, max: 0 })
        e.n++
        e.sum += ms
        if (ms > e.max) e.max = ms
      }}
    >
      <C {...props} />
    </Profiler>
  )
  return W
}
