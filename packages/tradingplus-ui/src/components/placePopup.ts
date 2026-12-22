// THE placement for every anchored popup (Popup, Dropdown, ColorPopover, DateField).
// The popup NEVER covers its trigger: it goes on a side of the trigger where the whole popup fits.
// horizontal trigger (auto: wider than tall) -> below, then above, then right, then left
// vertical trigger (taller than wide)        -> right, then left, then below, then above
// Below/above: it starts at the trigger's left edge, else centred on the trigger, else aligned to its right edge, else
// clamped inside the window. Right/left (the flyout of a vertical bar): it starts at the trigger's top, else aligned to
// its bottom edge, else clamped; it never sits over the other items of the bar, and it may overlay anything else.
// Only when the popup fits on none of the four sides is it centred in the whole window (side 'center'), the single
// case where it may overlap the trigger.
type Side = 'bottom' | 'top' | 'right' | 'left' | 'center'

export interface Placed {
  x: number
  y: number
  side: Side
  /** opened above the trigger */
  up: boolean
  vertical: boolean
  /** no side had room: centred in the window */
  centered: boolean
}

/**
 * Orientation of the bar a trigger sits in, read from its parent: the nearest ancestor (up to 4 levels) that is larger
 * than the trigger is the bar; taller than wide = 'v' (opens beside it), else 'h' (opens below/above it). undefined
 * when no ancestor is larger, so placePopup falls back to the trigger's own shape.
 */
export function triggerAxis(el: Element | null): 'h' | 'v' | undefined {
  if (!el) return undefined
  const t = el.getBoundingClientRect()
  let p = el.parentElement
  for (let i = 0; p && p !== document.body && i < 4; i++, p = p.parentElement) {
    const r = p.getBoundingClientRect()
    if (r.width > t.width + 4 || r.height > t.height + 4) return r.height > r.width ? 'v' : 'h'
  }
  return undefined
}

export function placePopup(
  r: DOMRect,
  w: number,
  h: number,
  gap = 4,
  axis?: 'h' | 'v',
  vw = window.innerWidth,
  vh = window.innerHeight
): Placed {
  const m = 8
  const vertical = (axis ?? (r.height > r.width ? 'v' : 'h')) === 'v'
  const fitsX = (x: number) => x >= m && x + w <= vw - m
  const fitsY = (y: number) => y >= m && y + h <= vh - m
  const fits: Record<Exclude<Side, 'center'>, boolean> = {
    bottom: w <= vw - 2 * m && vh - r.bottom - gap - m >= h,
    top: w <= vw - 2 * m && r.top - gap - m >= h,
    right: h <= vh - 2 * m && vw - r.right - gap - m >= w,
    left: h <= vh - 2 * m && r.left - gap - m >= w
  }
  const order: Exclude<Side, 'center'>[] = vertical
    ? ['right', 'left', 'bottom', 'top']
    : ['bottom', 'top', 'right', 'left']
  const side: Side = order.find((s) => fits[s]) ?? 'center'

  // cross-axis start: trigger edge, else centred on the trigger, else far edge, else the edge (clamped below)
  const alignX = () => {
    const centred = r.left + r.width / 2 - w / 2
    const aligned = r.right - w
    return fitsX(r.left) ? r.left : fitsX(centred) ? centred : fitsX(aligned) ? aligned : r.left
  }
  // beside the trigger (right/left) the popup always starts at the trigger's top, like a flyout from a vertical bar;
  // only when that runs past the window bottom does it align to the trigger's bottom edge, else it is clamped
  const alignY = () => {
    const aligned = r.bottom - h
    return fitsY(r.top) ? r.top : fitsY(aligned) ? aligned : r.top
  }

  let x: number
  let y: number
  if (side === 'bottom') {
    x = alignX()
    y = r.bottom + gap
  } else if (side === 'top') {
    x = alignX()
    y = r.top - gap - h
  } else if (side === 'right') {
    x = r.right + gap
    y = alignY()
  } else if (side === 'left') {
    x = r.left - gap - w
    y = alignY()
  } else {
    x = (vw - w) / 2
    y = (vh - h) / 2
  }
  return {
    x: Math.max(m, Math.min(x, vw - w - m)),
    y: Math.max(m, Math.min(y, vh - h - m)),
    side,
    up: side === 'top',
    vertical,
    centered: side === 'center'
  }
}
