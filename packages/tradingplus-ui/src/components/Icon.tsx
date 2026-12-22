import type { CSSProperties } from 'react'
import { ICON_PATHS } from './iconData'
import { CUSTOM_ICONS } from './toolMeta'

interface IconProps {
  name: string
  size?: number
  strokeWidth?: number
  fill?: string
  className?: string
  rail?: boolean | 'sm' | 'xs'
  style?: CSSProperties
}

/**
 * Inline Lucide icon: one shared <svg> wrapper (currentColor stroke, so it themes and tints on hover) with the
 * inner markup taken from the generated ICON_PATHS (static build-time data, never user input).
 */
export function Icon({ name, size = 16, fill = 'none', className, style, rail }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={name.startsWith('tool-') ? '2 2 24 24' : '0 0 24 24'}
      fill={fill}
      stroke="currentColor"
      strokeWidth="1.5px"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={
        'ic' +
        (rail === 'sm' ? ' h-3.5 w-3.5 shrink-0 text-fg2' : rail ? ' h-5 w-5 text-fg2' : '') +
        (className ? ' ' + className : '')
      }
      style={style}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] ?? CUSTOM_ICONS[name] ?? '' }}
    />
  )
}
