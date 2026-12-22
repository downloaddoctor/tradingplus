import type { SeriesData } from './vm'

interface Entry {
  n: number
  t: number
  c: number
  snap: unknown
  keep: boolean
}

// Snapshots of a live / replay session, taken at the start of the last bar of a run.
//  - anchor: the first snapshot (replay start), always kept.
//  - checkpoints: one every CHECKPOINT_STEP bars after the previous kept one, kept.
//  - latest: the newest snapshot, replaced by the next one (forward ticks and steps resume from it).
// Live rings (checkpoints = false) keep only the anchor and the latest: live never steps back.
// Going back resumes from the newest snapshot at or before the target bar and discards every newer
// one (light snapshots share their arrays by reference, so newer ones would be invalid after the
// restore). Example: start 20, checkpoint 70, latest 90; back to 80 uses 70, back to 50 uses 20.
const CHECKPOINT_STEP = 50
const MAX_KEPT = 64

export class ResumeRing {
  private key: string | null = null
  private items: Entry[] = []

  // checkpoints = false (live): only the anchor and the newest snapshot are kept, since live only resumes forward
  constructor(private readonly checkpoints: boolean = true) {}

  clear(): void {
    this.key = null
    this.items = []
  }

  take(key: string, d: SeriesData): { snap: unknown; n: number } | undefined {
    if (this.key !== key) return undefined
    const n = d.close.length
    for (let i = this.items.length - 1; i >= 0; i--) {
      const e = this.items[i]
      if (e.n <= n && d.time[e.n - 2] === e.t && d.close[e.n - 2] === e.c) {
        this.items.length = i + 1
        return { snap: e.snap, n: e.n }
      }
    }
    return undefined
  }

  put(key: string, d: SeriesData, snap: unknown): void {
    const n = d.close.length
    if (this.key !== key) {
      this.key = key
      this.items = []
    }
    // Only anchor and checkpoints survive; the previous latest is replaced.
    this.items = this.items.filter((e) => e.keep && e.n < n)
    const last = this.items[this.items.length - 1]
    const keep = !last || (this.checkpoints && n - last.n >= CHECKPOINT_STEP)
    this.items.push({ n, t: d.time[n - 2], c: d.close[n - 2], snap, keep })
    if (this.items.length > MAX_KEPT) this.items.splice(1, 1)
  }
}
