import { useEffect, useLayoutEffect } from 'react'
import type { RefObject } from 'react'
import { inlineVar } from '../state/themeValues'

/** Phones only: a toolbar too wide for the chart (minus the price scale) gets the 'bar-v' class (a column) instead of wrapping. */
export function useVerticalBar(ref: RefObject<HTMLElement | null>) {
  const fit = () => {
    const el = ref.current
    const wrap = el?.offsetParent
    if (!el || !wrap) return
    el.classList.remove('bar-v')
    if (!window.matchMedia('(max-width: 767px)').matches) return
    const price = parseFloat(inlineVar('--price-w', el)) || 0
    el.classList.toggle('bar-v', el.scrollWidth > wrap.clientWidth - price - 8)
  }
  useLayoutEffect(fit)
  useEffect(() => {
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  })
}
