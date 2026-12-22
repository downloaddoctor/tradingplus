import { useEffect } from 'react'
import type { MutableRefObject } from 'react'
import { panViewport } from '@tradingplus/chart-engine'
import type { Bar, ChartRenderer, Viewport } from '@tradingplus/chart-engine'

interface Deps {
  vpRef: MutableRefObject<Viewport>
  barsRef: MutableRefObject<Bar[]>
  rendererRef: MutableRefObject<ChartRenderer | null>
  benchRef: MutableRefObject<{ sum: number; n: number; max: number }>
  onViewport: (vp: Viewport, opts?: { priceShift?: number }) => void
}

export function useChartBench({ vpRef, barsRef, rendererRef, benchRef, onViewport }: Deps) {
  // Benchmark (?bench=1, runs on the 100000 demo candles): auto-pans for 5s, then reports average fps,
  // p95 and max frame time in an overlay, the console and window.__opbench.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('bench') !== '1') return
    let raf = 0
    let last = 0
    let t0 = 0
    let dir = 1
    const frames: number[] = []
    let btn: HTMLButtonElement | null = null
    const box = document.createElement('div')
    box.style.cssText =
      'position:fixed;right:8px;bottom:40px;z-index:99;background:var(--color-bg);color:var(--color-fg);font:11px monospace;padding:6px 8px;border:1px solid var(--color-border);white-space:pre'
    box.textContent = 'bench: warming up...'
    document.body.appendChild(box)
    const start = window.setTimeout(() => {
      const tick = (now: number) => {
        if (!t0) {
          t0 = now
          benchRef.current = { sum: 0, n: 0, max: 0 }
          delete (window as unknown as { __rprof?: unknown }).__rprof
          delete (window as unknown as { __prof?: unknown }).__prof
          delete (window as unknown as { __profNotes?: unknown }).__profNotes
        }
        if (last) frames.push(now - last)
        last = now
        const vp = vpRef.current
        const span = vp.right - vp.left
        if ((now - t0) % 2000 < 16) dir = -dir
        onViewport(panViewport(vp, dir * span * 0.004))
        if (now - t0 < 5000) {
          raf = requestAnimationFrame(tick)
          return
        }
        const sorted = [...frames].sort((a, b) => a - b)
        const avg = frames.reduce((a, b) => a + b, 0) / Math.max(1, frames.length)
        const rp = (window as unknown as { __rprof?: { n: number; sum: number; max: number } })
          .__rprof
        const res = {
          bars: barsRef.current.length,
          backend: rendererRef.current?.backend,
          frames: frames.length,
          renderCalls: benchRef.current.n,
          renderAvgMs: Number((benchRef.current.sum / Math.max(1, benchRef.current.n)).toFixed(2)),
          renderMaxMs: Number(benchRef.current.max.toFixed(1)),
          prof: (window as unknown as { __prof?: unknown }).__prof,
          notes: (window as unknown as { __profNotes?: unknown }).__profNotes,
          reactCommits: rp?.n ?? 0,
          reactAvgMs: Number(((rp?.sum ?? 0) / Math.max(1, rp?.n ?? 0)).toFixed(2)),
          reactMaxMs: Number((rp?.max ?? 0).toFixed(1)),
          avgFps: Math.round(1000 / avg),
          p95Ms: Number(sorted[Math.floor(sorted.length * 0.95)]?.toFixed(1)),
          maxMs: Number(sorted[sorted.length - 1]?.toFixed(1))
        }
        ;(window as unknown as { __opbench: unknown }).__opbench = res
        console.log('[Trading+ bench]', res)
        const text = JSON.stringify({ ...res, dpr: window.devicePixelRatio })
        btn = document.createElement('button')
        btn.textContent = 'Copy result'
        btn.style.cssText =
          'position:fixed;right:8px;bottom:12px;z-index:99;background:var(--color-bg);color:var(--color-fg);font:11px monospace;padding:4px 8px;border:1px solid var(--color-border);border-radius:6px;cursor:pointer'
        btn.onclick = () => {
          const done = () => {
            if (btn) btn.textContent = 'Copied'
          }
          if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(text).then(done, () => window.prompt('Copy:', text))
          } else window.prompt('Copy:', text)
        }
        document.body.appendChild(btn)
        box.style.cursor = 'pointer'
        box.title = 'Click to copy'
        box.onclick = () => btn?.click()
        box.textContent =
          'bench ' +
          res.backend +
          ' ' +
          res.bars +
          ' bars\navg ' +
          res.avgFps +
          ' fps\np95 ' +
          res.p95Ms +
          ' ms\nmax ' +
          res.maxMs +
          ' ms'
      }
      raf = requestAnimationFrame(tick)
    }, 2000)
    return () => {
      window.clearTimeout(start)
      cancelAnimationFrame(raf)
      box.remove()
      btn?.remove()
    }
  }, [onViewport])
}
