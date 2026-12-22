import type { ReactElement } from 'react'

interface TableOverlayProps {
  draws: Array<Record<string, unknown>>
}

interface CellRec {
  text?: string
  text_color?: unknown
  text_size?: unknown
  bgcolor?: unknown
}

const SIZE_PX: Record<string, number> = {
  'size.tiny': 8,
  'size.small': 10,
  'size.normal': 12,
  'size.large': 14,
  'size.huge': 16,
  'size.auto': 11
}

const POS: Record<string, string> = {
  'position.top_left': 'items-start justify-start',
  'position.top_center': 'items-start justify-center',
  'position.top_right': 'items-start justify-end',
  'position.middle_left': 'items-center justify-start',
  'position.middle_center': 'items-center justify-center',
  'position.middle_right': 'items-center justify-end',
  'position.bottom_left': 'items-end justify-start',
  'position.bottom_center': 'items-end justify-center',
  'position.bottom_right': 'items-end justify-end'
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)

/** table.new()/table.cell() objects drawn as a screen-anchored grid (not tied to bars). */
export function TableOverlay({ draws }: TableOverlayProps) {
  const tables = draws.filter((d) => d.kind === 'table' && !d.deleted)
  if (tables.length === 0) return null
  return (
    <>
      {tables.map((t, ti) => {
        const cols = Math.max(1, Number(t.columns) || 1)
        const rows = Math.max(1, Number(t.rows) || 1)
        const cells = (t.cells ?? {}) as Record<string, CellRec>
        const pos = POS[String(t.position)] ?? POS['position.top_right']
        const border = str(t.border_color)
        const items: ReactElement[] = []
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const cell = cells[c + ',' + r]
            const size = cell?.text_size
            const px = typeof size === 'number' && size > 0 ? size : (SIZE_PX[String(size)] ?? 10)
            items.push(
              <div
                key={r + ',' + c}
                className="whitespace-pre px-1.5 py-0.5"
                style={{
                  color: str(cell?.text_color) ?? 'var(--color-fg)',
                  fontSize: px + 'px',
                  background: str(cell?.bgcolor) ?? str(t.bgcolor) ?? 'transparent'
                }}
              >
                {cell?.text ?? ''}
              </div>
            )
          }
        }
        return (
          <div
            key={ti}
            className={'pointer-events-none absolute inset-0 z-[var(--z-overlay)] flex p-2 ' + pos}
          >
            <div
              className="grid"
              style={{
                gridTemplateColumns: 'repeat(' + cols + ', auto)',
                gap: border ? '1px' : 0,
                background: border ?? 'transparent'
              }}
            >
              {items}
            </div>
          </div>
        )
      })}
    </>
  )
}
