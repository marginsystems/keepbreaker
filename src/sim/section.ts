import type { Frame } from './frame.ts'
import type { Loads } from './load.ts'
import { rotate, v3 } from './math.ts'
import type { Support } from './support.ts'

export interface Flat {
  x: number
  z: number
}

export interface Cut {
  part: number
  y: number
  stones: number[]
  above: number[]
  area: number
}

export interface Bearing {
  cut: Cut
  weight: number
  center: Flat
  margin: number
  size: number
  pivot: Flat
  lean: Flat
  stress: Map<number, number>
}

const cross = (o: Flat, a: Flat, b: Flat): number => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x)

export function hull(points: Flat[]): Flat[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.z - b.z)
  if (p.length < 3) return p
  const half = (list: Flat[]): Flat[] => {
    const h: Flat[] = []
    for (const q of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], q) <= 1e-9) h.pop()
      h.push(q)
    }
    h.pop()
    return h
  }
  return [...half(p), ...half([...p].reverse())]
}

function edgeOf(h: Flat[], c: Flat): { margin: number; pivot: Flat; lean: Flat } {
  let best = Infinity
  let pivot = c
  let lean = { x: 1, z: 0 }
  for (let i = 0; i < h.length; i++) {
    const a = h[i]
    const b = h[(i + 1) % h.length]
    const ex = b.x - a.x
    const ez = b.z - a.z
    const len = Math.hypot(ex, ez) || 1
    const nx = ez / len
    const nz = -ex / len
    const d = -((c.x - a.x) * nx + (c.z - a.z) * nz)
    if (d < best) {
      best = d
      pivot = { x: c.x + nx * d, z: c.z + nz * d }
      lean = { x: nx, z: nz }
    }
  }
  return { margin: best, pivot, lean }
}

const seat = (f: Frame, L: Loads, i: number): number => {
  const h = f.stones[i].half
  return Math.max(L.seat[i], 2 * h.x * h.z)
}

function corners(f: Frame, i: number): Flat[] {
  const s = f.stones[i]
  const out: Flat[] = []
  for (const u of [0.8, -0.8])
    for (const v of [0.8, -0.8]) {
      const o = rotate(s.turn, v3(u * s.half.x * ((1 + s.taper) / 2), 0, v * s.half.z))
      out.push({ x: s.at.x + o.x, z: s.at.z + o.z })
    }
  return out
}

function spread(f: Frame, L: Loads, ids: number[], W: number, c: Flat): Map<number, number> {
  let live = ids
  let out = new Map<number, number>()
  for (let pass = 0; pass < 6; pass++) {
    let A = 0
    let gx = 0
    let gz = 0
    for (const i of live) {
      A += seat(f, L, i)
      gx += seat(f, L, i) * f.stones[i].at.x
      gz += seat(f, L, i) * f.stones[i].at.z
    }
    gx /= A
    gz /= A
    let xx = 0
    let zz = 0
    let xz = 0
    for (const i of live) {
      const s = f.stones[i]
      const a = seat(f, L, i)
      const dx = s.at.x - gx
      const dz = s.at.z - gz
      const own = (a * (s.half.x * s.half.x + s.half.z * s.half.z)) / 6
      xx += a * dx * dx + own
      zz += a * dz * dz + own
      xz += a * dx * dz
    }
    const det = xx * zz - xz * xz || 1
    const Mx = W * (c.x - gx)
    const Mz = W * (c.z - gz)
    const kx = (Mx * zz - Mz * xz) / det
    const kz = (Mz * xx - Mx * xz) / det
    out = new Map()
    const kept: number[] = []
    for (const i of live) {
      const s = f.stones[i]
      const v = W / A + kx * (s.at.x - gx) + kz * (s.at.z - gz)
      out.set(i, v)
      if (v > 0) kept.push(i)
    }
    if (kept.length === live.length || kept.length === 0) break
    live = kept
  }
  let sum = 0
  for (const [i, v] of out) sum += Math.max(0, v) * seat(f, L, i)
  const k = sum > 0 ? W / sum : 0
  for (const [i, v] of out) out.set(i, Math.max(0, v) * k)
  return out
}

const masonry = (f: Frame, i: number): boolean => {
  const t = f.stones[i].stuff
  return t === 'stone' || t === 'trim' || t === 'dark'
}

export function findCuts(f: Frame, step: number): Cut[] {
  const cuts: Cut[] = []
  const parts = new Map<number, number[]>()
  for (const i of f.order) {
    const s = f.stones[i]
    if (s.part < 0) continue
    const list = parts.get(s.part) ?? []
    list.push(i)
    parts.set(s.part, list)
  }
  for (const [part, list] of parts) {
    const solid = list.filter((i) => masonry(f, i))
    const lo = f.stones[solid[0]].at.y
    const hi = f.stones[solid[solid.length - 1]].at.y
    for (let y = lo + step; y < hi - 4; y += step) {
      const stones = solid.filter((i) => !f.stones[i].anchored && Math.abs(f.stones[i].at.y - y) < f.stones[i].half.y)
      if (stones.length < 4) continue
      const above = list.filter((i) => f.stones[i].at.y > y + step * 0.5)
      const area = stones.reduce((t, i) => t + 4 * f.stones[i].half.x * f.stones[i].half.z, 0)
      cuts.push({ part, y, stones, above, area })
    }
  }
  return cuts.sort((a, b) => a.y - b.y)
}

function rests(f: Frame, sup: Support, i: number): boolean {
  if (sup.reach[i] === Infinity) return false
  for (let k = f.start[i]; k < f.start[i + 1]; k++) if (f.rise[k] < 0 && sup.reach[f.next[k]] < 1.2) return true
  return false
}

export function bear(f: Frame, L: Loads, sup: Support, cut: Cut): Bearing | null {
  const ids = cut.stones.filter((i) => rests(f, sup, i))
  if (!ids.length) return null
  let W = 0
  let mx = 0
  let mz = 0
  for (const i of cut.above) {
    if (sup.reach[i] === Infinity) continue
    const s = f.stones[i]
    W += s.mass
    mx += s.mass * s.at.x
    mz += s.mass * s.at.z
  }
  if (W <= 0) return null
  const center = { x: mx / W, z: mz / W }
  const h = hull(ids.flatMap((i) => corners(f, i)))
  const e = edgeOf(h, center)
  let gx = 0
  let gz = 0
  let ga = 0
  for (const i of ids) {
    const a = seat(f, L, i)
    gx += f.stones[i].at.x * a
    gz += f.stones[i].at.z * a
    ga += a
  }
  const ox = center.x - gx / ga
  const oz = center.z - gz / ga
  const off = Math.hypot(ox, oz)
  if (off > 0.8) {
    const lean = { x: ox / off, z: oz / off }
    let far = -Infinity
    for (const p of h) far = Math.max(far, (p.x - center.x) * lean.x + (p.z - center.z) * lean.z)
    const reachOut = Math.min(far, Math.max(e.margin, 0) + 1.5)
    e.lean = lean
    e.pivot = { x: center.x + lean.x * reachOut, z: center.z + lean.z * reachOut }
    e.margin = Math.min(far, e.margin + 0.5)
  }
  let size = 0
  for (const p of h) size = Math.max(size, Math.hypot(p.x - center.x, p.z - center.z))
  return { cut, weight: W, center, size, ...e, stress: spread(f, L, ids, W, center) }
}
