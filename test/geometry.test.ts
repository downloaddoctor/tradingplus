import { describe, expect, it } from 'vitest'
import {
  buildGeometry,
  distToSegment,
  pointInPoly
} from '../packages/tradingplus-ui/src/components/drawing/geometry'

const sq = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 }
]

// distance from a point to the nearest segment of a built geometry
const far = (geo: ReturnType<typeof buildGeometry>, x: number, y: number) =>
  Math.min(...geo.segs.map((s) => distToSegment(x, y, s.x1, s.y1, s.x2, s.y2)))

describe('pointInPoly', () => {
  it('accepts a point inside', () => expect(pointInPoly(5, 5, sq)).toBe(true))
  it('rejects a point outside', () => expect(pointInPoly(15, 5, sq)).toBe(false))
})

describe('distToSegment', () => {
  it('is 0 on the line', () => expect(distToSegment(5, 0, 0, 0, 10, 0)).toBe(0))
  it('measures perpendicular distance', () => expect(distToSegment(5, 3, 0, 0, 10, 0)).toBe(3))
  it('measures to the end point past the end', () =>
    expect(distToSegment(13, 4, 0, 0, 10, 0)).toBe(5))
  it('handles a zero length segment', () => expect(distToSegment(3, 4, 0, 0, 0, 0)).toBe(5))
})

describe('buildGeometry', () => {
  it('selects a rect only near its lines', () => {
    const rect = buildGeometry(
      'rect',
      [
        { x: 100, y: 100 },
        { x: 500, y: 400 }
      ],
      800,
      600,
      undefined
    )
    expect(rect.segs.length).toBe(4)
    expect(far(rect, 300, 250)).toBeGreaterThan(22)
    expect(far(rect, 300, 100)).toBeLessThan(1)
  })

  it('builds the lines of a channel', () => {
    const chan = buildGeometry(
      'channel',
      [
        { x: 100, y: 300 },
        { x: 400, y: 200 },
        { x: 250, y: 400 }
      ],
      800,
      600,
      undefined
    )
    expect(chan.segs.length).toBeGreaterThanOrEqual(2)
  })
})
