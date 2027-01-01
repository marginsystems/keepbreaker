import { findBonds } from './bond.ts'
import { createMason, facing, ring, run, tiltOut, vault } from './mason.ts'
import type { Mason } from './mason.ts'
import { turn, v3 } from './math.ts'
import type { V3 } from './math.ts'
import { dice } from './random.ts'
import { BRIDGE, GATE, SPAN, TOWER, ground, onSpan } from './site.ts'
import type { Masonry, Stone, Stuff } from './types.ts'

interface Window {
  angle: number
  sill: number
  wide: number
  tall: number
}

interface Keep {
  x: number
  z: number
  base: number
  radius: number
  wall: number
  course: number
  high: number
  long: number
  flare: number
  bands: number[]
  windows: Window[]
  roof: number
}

const TO_GATE = Math.atan2(SPAN.dir.z, SPAN.dir.x)
const DOOR = BRIDGE.deck - TOWER.base
const around = (n: number, from: number, sill: number, wide: number, tall: number): Window[] =>
  Array.from({ length: n }, (_, i) => ({ angle: from + (i * Math.PI * 2) / n, sill, wide, tall }))

const MAIN: Keep = {
  ...TOWER,
  high: TOWER.course * TOWER.courses,
  long: 1.2,
  flare: 1.2,
  bands: [6.6, 12.4, 18.2],
  windows: [
    { angle: TO_GATE, sill: DOOR, wide: 2, tall: 3.2 },
    { angle: 1.9, sill: 0, wide: 2, tall: 3.4 },
    { angle: 1.3, sill: 8.2, wide: 0.9, tall: 2.6 },
    { angle: 2.4, sill: 8.2, wide: 0.9, tall: 2.6 },
    { angle: 4.2, sill: 8.2, wide: 0.9, tall: 2.6 },
    ...around(5, 0.3, 13.8, 1.1, 3).filter((w) => Math.abs(w.angle - 2.75) > 0.5),
    ...around(7, 0.2, 19.6, 1.5, 3.4).filter((w) => Math.abs(w.angle - 2.75) > 0.5),
  ],
  roof: TOWER.roof,
}

const POST: Keep = {
  x: GATE.at.x,
  z: GATE.at.z,
  base: GATE.base,
  radius: GATE.radius,
  wall: 1,
  course: 0.6,
  high: GATE.courses * 0.6,
  long: 1.25,
  flare: 0.8,
  bands: [6.6, 11],
  windows: [
    { angle: TO_GATE + Math.PI, sill: DOOR, wide: 2, tall: 3.2 },
    { angle: 1.3, sill: 7.8, wide: 0.8, tall: 2.2 },
    ...around(5, 0.6, 11.8, 1.1, 2),
  ],
  roof: 7.5,
}

const radiusAt = (k: Keep, h: number): number => k.radius + Math.max(0, 1 - h / 5.5) ** 1.6 * k.flare - h * 0.014

function opening(w: Window, h: number): number {
  const up = h - w.sill
  if (up < 0 || up > w.tall) return 0
  const spring = w.tall - w.wide * 0.6
  if (up < spring) return w.wide
  const t = (up - spring) / (w.tall - spring)
  return w.wide * Math.sqrt(Math.max(0, 1 - t * t))
}

function floor(m: Mason, k: Keep, y: number, r: number): void {
  const n = Math.round((2 * r) / 1.2)
  const w = (2 * r) / n
  for (let i = 0; i < n; i++) {
    const off = -r + (i + 0.5) * w
    const len = Math.sqrt(Math.max(0.5, r * r - off * off)) + 0.08
    const pieces = len > 2.5 ? 2 : 1
    for (let j = 0; j < pieces; j++) {
      const seg = (2 * len) / pieces
      m.put(v3(k.x + off, y - 0.15, k.z - len + (j + 0.5) * seg), v3(w / 2, 0.15, seg / 2), turn(0), 'timber')
    }
  }
}

function courses(m: Mason, k: Keep): { h: number; high: number; band: boolean }[] {
  const out: { h: number; high: number; band: boolean }[] = []
  const stops = [...k.bands, k.high]
  let h = 0
  stops.forEach((stop, i) => {
    const last = i === stops.length - 1
    const end = last ? stop : stop - 0.4
    const n = Math.max(1, Math.round((end - h) / k.course))
    const raw = Array.from({ length: n }, () => m.dice(0.8, 1.2))
    const sum = raw.reduce((a, b) => a + b, 0)
    const span = end - h
    for (const r of raw) {
      const high = (r / sum) * span
      out.push({ h, high, band: false })
      h += high
    }
    if (!last) {
      out.push({ h: end, high: 0.4, band: true })
      h = stop
    }
  })
  return out
}

function shaft(m: Mason, k: Keep): number {
  courses(m, k).forEach(({ h, high, band }, c) => {
    const lip = band ? 0.22 : 0
    const r = radiusAt(k, h)
    const outer = r + lip
    const thick = k.wall + Math.max(0, r - k.radius) + lip
    const stuff: Stuff = band ? 'trim' : h < 2.4 ? 'dark' : 'stone'
    const gaps: [number, number][] = []
    for (const w of k.windows) {
      const o = opening(w, h + high / 2)
      if (o > 0.25) gaps.push([w.angle, o / outer])
    }
    const list = ring(m, {
      x: k.x,
      z: k.z,
      y: k.base + h,
      outer,
      thick,
      high,
      long: k.long * (high / k.course) ** 0.5,
      shift: c % 2 ? 0.5 : 0,
      stuff,
      gaps,
    })
    if (c === 0) list.forEach((s) => (s.anchored = true))
    if (band) floor(m, k, k.base + h + high, outer - thick)
  })
  const top = k.base + k.high
  floor(m, k, top, radiusAt(k, k.high) - k.wall)
  return top
}

function crown(m: Mason, k: Keep, y: number): number {
  const { x, z } = k
  const r = radiusAt(k, k.high)
  const n = Math.round((2 * Math.PI * r) / 1.3)
  const g = Math.min(1, k.radius / 5)
  for (let c = 0; c < 2; c++) {
    const out = (0.35 + c * 0.35) * g
    ring(m, { x, z, y, outer: r - 0.45, thick: 0.75, high: 0.5, long: k.long, shift: c * 0.5 })
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      const mid = r - 0.22 + out / 2
      m.put(
        v3(x + Math.cos(a) * mid, y + 0.25, z + Math.sin(a) * mid),
        v3(0.26, 0.25, 0.23 + out / 2),
        facing(a),
        'trim',
      )
    }
    y += 0.5
  }
  const outer = r + 0.95 * g
  ring(m, { x, z, y, outer, thick: 2.2, high: 0.45, long: k.long, shift: 0, stuff: 'trim' })
  const walk = y + 0.45
  for (let c = 0; c < 2; c++)
    ring(m, { x, z, y: walk + c * 0.5, outer, thick: 0.6, high: 0.5, long: k.long, shift: c * 0.5 })
  const teeth = Math.round((2 * Math.PI * outer) / 2.3)
  for (let i = 0; i < teeth; i++) {
    const a = ((i + 0.5) / teeth) * Math.PI * 2
    const mid = outer - 0.3
    m.put(
      v3(x + Math.cos(a) * mid, walk + 1.4, z + Math.sin(a) * mid),
      v3(0.62, 0.4, 0.3),
      facing(a),
      'stone',
      (outer - 0.6) / outer,
    )
    m.put(
      v3(x + Math.cos(a) * mid, walk + 1.92, z + Math.sin(a) * mid),
      v3(0.68, 0.12, 0.36),
      facing(a),
      'trim',
      (outer - 0.6) / outer,
    )
  }
  return walk
}

function roof(m: Mason, k: Keep, y: number): void {
  const { x, z } = k
  const r0 = radiusAt(k, k.high) - 0.7
  const drum = k.roof > 10 ? 3 : 2
  const rows0 = Math.round(drum / 0.5)
  for (let c = 0; c < rows0; c++)
    ring(m, {
      x,
      z,
      y: y + c * 0.5,
      outer: r0,
      thick: 0.6,
      high: 0.5,
      long: 1.2,
      shift: (c % 2) * 0.5,
      gaps:
        c >= rows0 - 3 && c < rows0 - 1
          ? [0, 1, 2, 3, 4, 5].map((i): [number, number] => [i * 1.047 + 0.3, 0.7 / r0])
          : [],
    })
  ring(m, { x, z, y: y + drum - 0.3, outer: r0 + 0.5, thick: 1.1, high: 0.3, long: 1.2, shift: 0.2, stuff: 'timber' })
  const foot = y + drum - 0.05
  const R = r0 + 0.45
  const H = k.roof
  const rows = Math.round(H)
  const flare = (u: number): number => R * (1 - u) * (1 - 0.25 * Math.sin(Math.PI * u)) + 0.12
  for (let i = 0; i < rows; i++) {
    const t0 = i / rows
    const t1 = (i + 1) / rows
    const a0 = flare(t0)
    const a1 = flare(t1)
    const r = (a0 + a1) / 2
    const rise = H / rows
    const lean = Math.atan2(a0 - a1, rise)
    const slope = Math.hypot(a0 - a1, rise)
    const n = Math.max(5, Math.round((2 * Math.PI * r) / 1.3))
    for (let j = 0; j < n; j++) {
      const a = ((j + (i % 2) * 0.5) / n) * Math.PI * 2
      const half = v3(Math.tan(Math.PI / n) * a0 + 0.02, slope / 2 + 0.05, 0.14)
      m.put(
        v3(x + Math.cos(a) * r, foot + (t0 + t1) * 0.5 * H, z + Math.sin(a) * r),
        half,
        tiltOut(a, -lean),
        'slate',
        1,
        a1 / a0,
      )
    }
  }
  m.put(v3(x, foot + H + 1.4, z), v3(0.1, 2, 0.1), turn(0), 'iron')
  m.put(v3(x, foot + H + 0.4, z), v3(0.3, 0.3, 0.3), turn(0.7), 'iron')
}

function turret(m: Mason, k: Keep, angle: number, h: number): void {
  const d = radiusAt(k, h) + 0.5
  const x = k.x + Math.cos(angle) * d
  const z = k.z + Math.sin(angle) * d
  let y = k.base + h
  const R = 1.7
  for (let c = 0; c < 6; c++) {
    const r = 0.6 + (c / 5) * (R - 0.6)
    const back = (R - r) * 0.8
    const bx = x - Math.cos(angle) * back
    const bz = z - Math.sin(angle) * back
    for (let q = 0; q < 4; q++) {
      const a = angle + (q * Math.PI) / 2 + (c % 2) * 0.785
      m.put(
        v3(bx + Math.cos(a) * r * 0.45, y + 0.2, bz + Math.sin(a) * r * 0.45),
        v3(r * 0.75, 0.2, r * 0.45),
        facing(a),
        'trim',
        0.3,
      )
    }
    y += 0.4
  }
  const top = k.base + k.high + 3.2
  let c = 0
  while (y < top) {
    const slit = c % 7 === 4 || c % 7 === 5
    ring(m, {
      x,
      z,
      y,
      outer: R,
      thick: 0.6,
      high: 0.5,
      long: 0.9,
      shift: (c % 2) * 0.5,
      gaps: slit ? [[angle, 0.3]] : [],
    })
    y += 0.5
    c++
  }
  ring(m, { x, z, y, outer: R + 0.25, thick: 0.9, high: 0.35, long: 0.9, shift: 0, stuff: 'trim' })
  y += 0.3
  const H = 5.5
  const rows = 6
  for (let i = 0; i < rows; i++) {
    const a0 = (R + 0.3) * (1 - i / rows) + 0.08
    const a1 = (R + 0.3) * (1 - (i + 1) / rows) + 0.08
    const r = (a0 + a1) / 2
    const rise = H / rows
    const n = Math.max(5, Math.round((2 * Math.PI * r) / 1))
    for (let j = 0; j < n; j++) {
      const a = ((j + (i % 2) * 0.5) / n) * Math.PI * 2
      const half = v3(Math.tan(Math.PI / n) * a0 + 0.02, Math.hypot(a0 - a1, rise) / 2 + 0.05, 0.12)
      m.put(
        v3(x + Math.cos(a) * r, y + (i + 0.5) * rise, z + Math.sin(a) * r),
        half,
        tiltOut(a, -Math.atan2(a0 - a1, rise)),
        'slate',
        1,
        a1 / a0,
      )
    }
  }
  m.put(v3(x, y + H + 0.8, z), v3(0.08, 1.1, 0.08), turn(0), 'iron')
}

function keep(m: Mason, k: Keep): void {
  const walk = crown(m, k, shaft(m, k))
  if (k.roof) roof(m, k, walk)
}

function clear(s: number, y: number): boolean {
  return Math.hypot(s - BRIDGE.mid, y - BRIDGE.spring) < BRIDGE.radius + BRIDGE.deep * 0.7
}

function buried(s: number, y: number, off: number): boolean {
  const p = SPAN.at(s, y, off)
  return ground(p.x, p.z) > y
}

function bridge(m: Mason): void {
  const { deck, thick, from, to, mid, radius, deep, spring, foot, course } = BRIDGE
  const first = m.stones.length
  const lay = (list: Stone[], y: number, c: number): void => {
    for (const s of list) if (c === 0 || ground(s.at.x, s.at.z) > y - course * 1.6) s.anchored = true
  }
  const low = 6
  for (let c = 0; c < low; c++) {
    const y = foot + c * 1.1
    for (const [a, b] of [
      [from, mid - radius],
      [mid + radius, to],
    ]) {
      const wide = thick + 1.2 - c * 0.2
      lay(
        run(m, {
          on: SPAN,
          a,
          b,
          y,
          thick: wide,
          high: 1.1,
          long: 2.2,
          shift: (c % 2) * 0.5,
          stuff: 'dark',
          open: (s, h) => buried(s, h, 0),
        }),
        y,
        c,
      )
    }
  }
  const start = foot + low * 1.1
  const count = Math.round((deck - start) / course)
  for (let c = 0; c < count; c++) {
    const y = start + c * course
    const top = c === count - 1
    const below = y < spring - 0.01
    const impost = below && y > spring - course - 0.01
    const rows = top ? 1 : 2
    for (let r = 0; r < rows; r++) {
      const w = (top ? thick + 0.5 : thick + (impost ? 0.4 : 0)) / rows
      const off = rows === 1 ? 0 : (r - 0.5) * w
      const spans = below
        ? [
            [from, mid - radius],
            [mid + radius, to],
          ]
        : [[from, to]]
      for (const [a, b] of spans)
        lay(
          run(m, {
            on: SPAN,
            a,
            b,
            y,
            off,
            thick: w,
            high: course,
            long: 1.3,
            shift: (c + r) % 2 ? 0.5 : 0,
            stuff: top || impost ? 'trim' : below ? 'dark' : 'stone',
            open: (s, h) => (!below && clear(s, h)) || buried(s, h, off),
          }),
          y,
          c + 1,
        )
    }
    if (!top && y < deck - 3)
      for (const side of [-1, 1])
        for (const at of [mid - radius - 1.3, mid + radius + 1.3]) {
          const out = 0.9 - Math.max(0, y - spring) * 0.12
          const p = SPAN.at(at, y + course / 2, side * (thick / 2 + out / 2))
          if (ground(p.x, p.z) > y) continue
          lay([m.put(p, v3(0.7, course / 2, out / 2), SPAN.rot, below ? 'dark' : 'trim')], y, c + 1)
        }
  }
  const bow = vault(m, { on: SPAN, mid, spring, radius, deep, thick: thick + 0.24, rows: 2 })
  const ringed = new Set(bow.ring)
  for (const side of [-1, 1]) {
    const base = { on: SPAN, a: from + 1.6, b: to - 0.6, off: side * (thick / 2 - 0.05), thick: 0.5, long: 1.2 }
    run(m, { ...base, y: deck, high: 0.5, shift: 0 })
    run(m, { ...base, y: deck + 0.5, high: 0.5, shift: 0.5 })
    for (let s = base.a + 0.6; s < base.b - 0.5; s += 2.1)
      m.put(SPAN.at(s, deck + 1.3, base.off), v3(0.55, 0.3, 0.27), SPAN.rot, 'trim')
  }
  for (let i = first; i < m.stones.length; i++) {
    const p = m.stones[i].at
    if (!ringed.has(i) && Math.abs(onSpan(p.x, p.z).s - mid) < radius + 0.2 - m.stones[i].grain * 1.2) bow.load.push(i)
  }
}

function cells(m: Mason): void {
  const seeds: V3[] = []
  const order = m.stones.map((s, i) => ({ i, k: m.dice() })).sort((a, b) => a.k - b.k)
  const gap = (a: V3, b: V3): number => Math.hypot(a.x - b.x, (a.y - b.y) * 1.4, a.z - b.z)
  for (const { i } of order) {
    const p = m.stones[i].at
    if (seeds.every((s) => gap(s, p) > 2.4)) seeds.push(p)
  }
  for (const s of m.stones) {
    let best = Infinity
    seeds.forEach((p, i) => {
      const d = gap(s.at, p) + s.grain * 0.4
      if (d < best) {
        best = d
        s.cell = i
      }
    })
  }
}

let built: Masonry | null = null

export function buildCastle(): Masonry {
  if (built) return built
  const m = createMason(dice(11))
  keep(m, MAIN)
  m.part = -2
  turret(m, MAIN, 2.75, 12)
  m.part = 1
  keep(m, POST)
  m.part = -1
  bridge(m)
  cells(m)
  built = { stones: m.stones, bonds: findBonds(m.stones), arches: m.arches }
  return built
}
