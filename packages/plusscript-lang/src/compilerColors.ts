// Named colors of the language and color helpers.
export const COLORS: Record<string, string> = {
  'color.red': '#f23645',
  'color.green': '#089981',
  'color.blue': '#2962ff',
  'color.orange': '#ff9800',
  'color.yellow': '#f5c542',
  'color.purple': '#9c27b0',
  'color.white': '#ffffff',
  'color.gray': '#787b86',
  'color.aqua': '#00bcd4',
  'color.fuchsia': '#ff00ff',
  'color.lime': '#00e676',
  'color.teal': '#008080',
  'color.maroon': '#800000',
  'color.black': '#000000',
  'color.silver': '#b2b5be',
  'color.navy': '#311b92',
  'color.olive': '#808000'
}
export const hexOf = (c: string): string => COLORS[c] ?? c
export const withAlpha = (hex: string, transp: number): string => {
  const h = hex.slice(0, 7)
  const a = Math.round((1 - Math.min(100, Math.max(0, transp)) / 100) * 255)
  return h + a.toString(16).padStart(2, '0')
}
