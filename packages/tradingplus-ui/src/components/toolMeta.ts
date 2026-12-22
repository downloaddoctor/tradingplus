import type { ToolType } from '../state/store'

/** Left-rail groups in toolbar order. */
export const TOOL_GROUPS: { label: string; tools: ToolType[] }[] = [
  { label: 'Lines', tools: ['trendline', 'hline', 'vline', 'channel', 'path'] },
  { label: 'Fibonacci', tools: ['fib'] },
  { label: 'Shapes', tools: ['rect'] },
  { label: 'Projection', tools: ['long', 'short'] },
  { label: 'Measurer', tools: ['dateprice'] }
]

export const TOOL_LABELS: Record<ToolType, string> = {
  cursor: 'Cursor',
  crosshair: 'Crosshair',
  trendline: 'Trend Line',
  hline: 'Horizontal Line',
  vline: 'Vertical Line',
  channel: 'Parallel Channel',
  path: 'Path',
  fib: 'Fibonacci Retracement',
  rect: 'Rectangle',
  dateprice: 'Date and Price Range',
  long: 'Long Position',
  short: 'Short Position'
}

export const TOOL_ICONS: Record<ToolType, string> = {
  cursor: 'mouse-pointer-2',
  crosshair: 'crosshair',
  trendline: 'tool-trend',
  hline: 'move-horizontal',
  vline: 'move-vertical',
  channel: 'tool-channel',
  path: 'tool-path',
  fib: 'tool-fib',
  rect: 'tool-rect',
  dateprice: 'tool-dateprice',
  long: 'tool-long',
  short: 'tool-short'
}

// Custom 'tool-*' icons are drawn on a 28px grid (point-and-line glyphs); Icon.tsx wraps them.
export const CUSTOM_ICONS: Record<string, string> = {
  'tool-trend':
    "<circle cx='19.5' cy='7.5' r='2'/><circle cx='7.5' cy='19.5' r='2'/><path d='M8.9 18.1L18.1 8.9'/>",
  'tool-channel':
    "<circle cx='4' cy='14' r='1.8'/><circle cx='20' cy='4' r='1.8'/><circle cx='11' cy='21' r='1.8'/><path d='M5.6 13L18.4 5M5 24.8L9.4 22M12.6 20L24 12.9'/>",
  'tool-rect':
    "<circle cx='5.5' cy='5.5' r='2'/><circle cx='22.5' cy='5.5' r='2'/><circle cx='22.5' cy='22.5' r='2'/><circle cx='5.5' cy='22.5' r='2'/><path d='M7.5 5.5h13M7.5 22.5h13M5.5 7.5v13M22.5 7.5v13'/>",
  'tool-fib':
    "<path d='M3 4.5h22M3 10.5h19M3 16.5h22M8 22.5h17'/><circle cx='5.5' cy='22.5' r='2'/><circle cx='24' cy='10.5' r='1.6'/>",
  'tool-path':
    "<path d='M2 19l6-6'/><circle cx='9.5' cy='11.5' r='1.7'/><path d='M10.7 12.7l4.6 4.6'/><circle cx='16.5' cy='18.5' r='1.7'/><path d='M17.7 17.3L25 10M20.5 9.5h4.5V14'/>",
  'tool-dateprice':
    "<path d='M6.5 23.5H24V6.5M21.5 4.5H4v17'/><circle cx='4.5' cy='23.5' r='1.7'/><circle cx='23.5' cy='4.5' r='1.7'/><path d='M13.5 9v12M11 11l2.5-3 2.5 3M6.5 15h13M17 12.5l3 2.5-3 2.5'/>",
  'tool-long':
    "<circle cx='5.5' cy='6.5' r='2'/><circle cx='5.5' cy='22.5' r='2'/><path d='M7.5 6.5H25M4 17.5h21M7.5 22.5H25M14 9v6h3.5'/>",
  'tool-short':
    "<circle cx='5.5' cy='6.5' r='2'/><circle cx='5.5' cy='22.5' r='2'/><path d='M7.5 6.5H25M4 11.5h21M7.5 22.5H25M17.5 14.5h-3.5a1.2 1.2 0 0 0 0 2.4h2a1.2 1.2 0 0 1 0 2.4H12'/>",
  'bell-plus':
    "<path d='M10.268 21a2 2 0 0 0 3.464 0M13.2 3.3a6 6 0 0 0-7.2 5.9c0 7-3 9-3 9h18s-1.4-.9-2.4-4M18 2v6M15 5h6'/>"
}
