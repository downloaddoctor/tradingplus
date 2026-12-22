import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'packages/tradingplus-ui/public/icons')
mkdirSync(outDir, { recursive: true })

// White tile, thick black rising arrow: one idea, readable down to 16px.
const BG = '#ffffff'
const FG = '#000000'
const SW = 48
const LINE = [
  [104, 372],
  [206, 262],
  [284, 316],
  [404, 160]
]
const HEAD = [
  [310, 150],
  [410, 150],
  [410, 250]
]
// Maskable: full-bleed background, artwork shrunk into the safe zone.
const SAFE = 0.7

const toPath = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join('')

const svg = [
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 512 512'>`,
  `  <rect width='512' height='512' rx='112' fill='${BG}'/>`,
  `  <g fill='none' stroke='${FG}' stroke-width='${SW}' stroke-linecap='round' stroke-linejoin='round'>`,
  `    <path d='${toPath(LINE)}'/>`,
  `    <path d='${toPath(HEAD)}'/>`,
  `  </g>`,
  `</svg>`,
  ``
].join('\n')

const crc32 = (buf) => {
  let c = ~0
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}

const chunk = (type, data) => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const typeBuf = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])))
  return Buffer.concat([len, typeBuf, data, crc])
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

const rrect = (x, y, w, h, r) => (px, py) => {
  if (px < x || px > x + w || py < y || py > y + h) return false
  const cx = px < x + r ? x + r : px > x + w - r ? x + w - r : px
  const cy = py < y + r ? y + r : py > y + h - r ? y + h - r : py
  return Math.hypot(px - cx, py - cy) <= r
}

const segDist = (px, py, a, b) => {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy))
}

// Round caps and joins come for free from the distance test.
const strokeHit = (pts, w) => (px, py) => {
  for (let i = 0; i < pts.length - 1; i++) {
    if (segDist(px, py, pts[i], pts[i + 1]) <= w / 2) return true
  }
  return false
}

const solid = (hex) => {
  const c = rgb(hex)
  return () => c
}

const scaled = (pts) => pts.map(([x, y]) => [256 + (x - 256) * SAFE, 256 + (y - 256) * SAFE])

const buildShapes = (full) => {
  const k = full ? SAFE : 1
  const line = full ? scaled(LINE) : LINE
  const head = full ? scaled(HEAD) : HEAD
  return [
    { hit: full ? () => true : rrect(0, 0, 512, 512, 112), color: solid(BG) },
    { hit: strokeHit(line, SW * k), color: solid(FG) },
    { hit: strokeHit(head, SW * k), color: solid(FG) }
  ]
}

const SAMPLES = 4

const makePng = (size, full) => {
  const shapes = buildShapes(full).reverse()
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1)
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0]
      let n = 0
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const px = ((x + (sx + 0.5) / SAMPLES) * 512) / size
          const py = ((y + (sy + 0.5) / SAMPLES) * 512) / size
          const s = shapes.find((sh) => sh.hit(px, py))
          if (!s) continue
          const c = s.color(px, py)
          for (let k = 0; k < 3; k++) sum[k] += c[k]
          n++
        }
      }
      const i = rowStart + 1 + x * 4
      for (let k = 0; k < 3; k++) raw[i + k] = n ? Math.round(sum[k] / n) : 0
      raw[i + 3] = Math.round((n / SAMPLES ** 2) * 255)
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

writeFileSync(join(outDir, 'icon.svg'), svg)
for (const size of [192, 512]) {
  writeFileSync(join(outDir, `icon-${size}.png`), makePng(size, false))
}
writeFileSync(join(outDir, 'icon-maskable-512.png'), makePng(512, true))
console.log('Icons generated')
