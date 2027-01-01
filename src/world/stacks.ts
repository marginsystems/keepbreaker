import { clamp, smooth, v3 } from '../sim/math.ts'
import { BRIDGE, FIELD, FOOT, ROCKS, SPAN, clearChannel, lid, outline } from '../sim/site.ts'
import type { Rock } from '../sim/site.ts'
import { merge, sheet } from './sheet.ts'
import type { Sheet } from './sheet.ts'

interface Scan {
  position: Float32Array
  normal: Float32Array
  uv: Float32Array
  index: Uint32Array
}

export function readScan(buf: ArrayBuffer): Scan {
  const [nv, nt] = new Uint32Array(buf, 0, 2)
  let o = 8
  const take = (n: number): Float32Array => {
    const a = new Float32Array(buf, o, n)
    o += n * 4
    return a
  }
  return { position: take(nv * 3), normal: take(nv * 3), uv: take(nv * 2), index: new Uint32Array(buf, o, nt * 3) }
}

const STRIP = { long: 16, tall: 5.1 }

interface Ring {
  r: (a: number) => number
  top: (a: number) => number
}

function ringOf(k: Rock): Ring {
  const n = 256
  const R = new Float32Array(n + 1)
  const T = new Float32Array(n + 1)
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2
    R[i] = outline(k, a)
    T[i] = lid(k, k.x + Math.cos(a) * R[i], k.z + Math.sin(a) * R[i], 1)
  }
  const at = (A: Float32Array, a: number): number => {
    const u = ((((a / (Math.PI * 2)) % 1) + 1) % 1) * n
    const i = Math.min(n - 1, Math.floor(u))
    return A[i] + (A[i + 1] - A[i]) * (u - i)
  }
  return { r: (a) => at(R, a), top: (a) => at(T, a) }
}

function push(x: number, z: number): [number, number] {
  const c = clearChannel(x, z)
  if (c <= 0) return [x, z]
  const s = (x - SPAN.from.x) * SPAN.dir.x + (z - SPAN.from.z) * SPAN.dir.z
  const sign = s < BRIDGE.mid ? -1 : 1
  return [x + SPAN.dir.x * c * sign, z + SPAN.dir.z * c * sign]
}

const BINS = 48

function profile(scan: Scan, lo: number, hi: number): Float32Array {
  const sum = new Float32Array(BINS)
  const cnt = new Float32Array(BINS)
  for (let i = 0; i < scan.position.length; i += 3) {
    const v = scan.position[i + 1]
    if (v < lo || v > hi) continue
    const b = clamp(Math.floor(scan.position[i] * BINS), 0, BINS - 1)
    sum[b] += scan.position[i + 2]
    cnt[b]++
  }
  const out = new Float32Array(BINS)
  for (let b = 0; b < BINS; b++) {
    let s = 0
    let c = 0
    for (let d = -2; d <= 2; d++) {
      const q = clamp(b + d, 0, BINS - 1)
      s += sum[q]
      c += cnt[q]
    }
    out[b] = c ? s / c : 0
  }
  return out
}

interface Tier {
  y0: number
  y1: number
  out: number
  wraps: number
  turn: number
  depth: number
  last: boolean
}

function tiers(k: Rock): Tier[] {
  const tall = k.top - FOOT
  const count = Math.max(1, Math.round(tall / 8))
  const list: Tier[] = []
  for (let t = 0; t < count; t++) {
    const h = tall / count
    const out = (count - 1 - t) * 2.2
    const around = Math.PI * 2 * (k.r + out)
    const wraps = Math.max(2, 2 * Math.round(around / ((STRIP.long * h) / STRIP.tall) / 2))
    list.push({
      y0: FOOT + t * h - (t ? 1.2 : 0),
      y1: FOOT + (t + 1) * h,
      out,
      wraps,
      turn: k.seed + t * 1.3,
      depth: (h / STRIP.tall) * 1.1,
      last: t === count - 1,
    })
  }
  return list
}

function wrapRock(scan: Scan, k: Rock, ring: Ring, tier: Tier, crest: Float32Array): Sheet {
  const nv = scan.position.length / 3
  const W = tier.wraps
  const position = new Float32Array(nv * 3 * W)
  const normal = new Float32Array(nv * 3 * W)
  const uv = new Float32Array(nv * 2 * W)
  const index = new Uint32Array(scan.index.length * W)
  const arc = (Math.PI * 2) / W
  for (let w = 0; w < W; w++) {
    const flip = w % 2 === 1
    for (let i = 0; i < nv; i++) {
      const u = scan.position[i * 3]
      const v = clamp(scan.position[i * 3 + 1], -0.1, 1.1)
      const d = scan.position[i * 3 + 2] - crest[clamp(Math.floor(u * BINS), 0, BINS - 1)]
      const a = tier.turn - (w + (flip ? 1 - u : u)) * arc
      const ca = Math.cos(a)
      const sa = Math.sin(a)
      const top = tier.last ? ring.top(a) + 0.15 : tier.y1 + (ring.r(a) - k.r) * 1.5
      const y = tier.y0 + v * (top - tier.y0)
      const tuck = smooth((v - 0.85) / 0.2) * (tier.last ? 0.5 : 1.8)
      const r = ring.r(a) + tier.out + d * tier.depth + 0.3 - tuck
      const [x, z] = push(k.x + ca * r, k.z + sa * r)
      const o = (w * nv + i) * 3
      position[o] = x
      position[o + 1] = y
      position[o + 2] = z
      const nx = scan.normal[i * 3] * (flip ? -1 : 1)
      const nz = scan.normal[i * 3 + 2]
      normal[o] = sa * nx + ca * nz
      normal[o + 1] = scan.normal[i * 3 + 1]
      normal[o + 2] = -ca * nx + sa * nz
    }
    uv.set(scan.uv, w * nv * 2)
    for (let t = 0; t < scan.index.length; t += 3) {
      const o = w * scan.index.length + t
      index[o] = scan.index[t] + w * nv
      index[o + 1] = scan.index[t + (flip ? 2 : 1)] + w * nv
      index[o + 2] = scan.index[t + (flip ? 1 : 2)] + w * nv
    }
  }
  return { position, normal, uv, index }
}

function core(k: Rock): Sheet {
  const cols = 72
  const rows = 16
  const list = tiers(k)
  const side: [number, number][] = []
  for (const t of list) side.push([t.y0, t.out - 0.6], [t.y1 - 1.5, t.out - 1], [t.y1 - 0.3, t.out - 0.4])
  side.pop()
  const S = side.length
  return sheet(
    cols,
    rows + S,
    (i, j) => {
      const a = ((i % cols) / cols) * Math.PI * 2
      const r0 = outline(k, a)
      if (j < S) {
        const r = r0 + side[j][1]
        const [x, z] = push(k.x + Math.cos(a) * r, k.z + Math.sin(a) * r)
        return v3(x, side[j][0], z)
      }
      const t = 1 - (j - S) / rows
      const r = (r0 - 0.1) * t
      const [x, z] = push(k.x + Math.cos(a) * r, k.z + Math.sin(a) * r)
      return v3(x, lid(k, x, z, t), z)
    },
    true,
  )
}

interface Stacks {
  walls: Sheet
  cores: Sheet
}

export function buildStacks(scan: Scan): Stacks {
  const crest = profile(scan, 0.8, 1.1)
  const walls = ROCKS.flatMap((k) => {
    const ring = ringOf(k)
    return tiers(k).map((t) => wrapRock(scan, k, ring, t, crest))
  })
  return { walls: merge(walls, false), cores: merge(ROCKS.map(core), true) }
}

export function loneStack(scan: Scan): Stacks {
  const k: Rock = { x: -200, z: 0, r: 3.5, top: 8, seed: 5, dome: 3.5 }
  const crest = profile(scan, 0.8, 1.1)
  const ring = ringOf(k)
  const shift = (s: Sheet): Sheet => {
    for (let i = 0; i < s.position.length; i += 3) s.position[i] -= k.x
    return s
  }
  return {
    walls: shift(
      merge(
        tiers(k).map((t) => wrapRock(scan, k, ring, t, crest)),
        false,
      ),
    ),
    cores: shift(core(k)),
  }
}

export function rasterize(parts: Sheet[]): Float32Array {
  const { x0, z0, size, n } = FIELD
  const h = new Float32Array((n + 1) * (n + 1)).fill(-14)
  const c = size / n
  for (const p of parts) {
    const P = p.position
    for (let t = 0; t < p.index.length; t += 3) {
      const A = p.index[t] * 3
      const B = p.index[t + 1] * 3
      const C = p.index[t + 2] * 3
      const ax = (P[A] - x0) / c
      const az = (P[A + 2] - z0) / c
      const bx = (P[B] - x0) / c
      const bz = (P[B + 2] - z0) / c
      const cx = (P[C] - x0) / c
      const cz = (P[C + 2] - z0) / c
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz)
      const i0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)))
      const i1 = Math.min(n, Math.ceil(Math.max(ax, bx, cx)))
      const j0 = Math.max(0, Math.floor(Math.min(az, bz, cz)))
      const j1 = Math.min(n, Math.ceil(Math.max(az, bz, cz)))
      const top = Math.max(P[A + 1], P[B + 1], P[C + 1])
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const k = j * (n + 1) + i
          if (Math.abs(det) < 1e-6) {
            if (Math.abs(i - ax) < 0.75 && Math.abs(j - az) < 0.75) h[k] = Math.max(h[k], top)
            continue
          }
          const l1 = ((bz - cz) * (i - cx) + (cx - bx) * (j - cz)) / det
          const l2 = ((cz - az) * (i - cx) + (ax - cx) * (j - cz)) / det
          const l3 = 1 - l1 - l2
          if (l1 < -0.05 || l2 < -0.05 || l3 < -0.05) continue
          h[k] = Math.max(h[k], l1 * P[A + 1] + l2 * P[B + 1] + l3 * P[C + 1])
        }
    }
  }
  return h
}
