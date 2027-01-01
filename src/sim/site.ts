import { line } from './mason.ts'
import { clamp, smooth, v3 } from './math.ts'
import { fbm } from './noise.ts'
import { RELIEF } from './generated/relief.ts'

export const SEA = 0
export const TOWER = { x: 0, z: 0, base: 12, radius: 5, wall: 1.1, course: 0.55, courses: 44, roof: 13 }
export const SPAN = line(v3(4.4, 0, 1.4), v3(33, 0, 10.5))
export const BRIDGE = {
  deck: 18.6,
  thick: 3.4,
  from: 3,
  to: 28.5,
  mid: 15.5,
  radius: 7,
  deep: 1.1,
  spring: 9.25,
  foot: -0.65,
  course: 0.55,
}
export const GATE = { at: SPAN.at(31.5, 0), base: 12, radius: 3.8, courses: 24 }
export const SHIP = { x: 40, z: 88, deck: 4.2 }

export interface Rock {
  x: number
  z: number
  r: number
  top: number
  seed: number
  dome: number
}

export const ROCKS: Rock[] = [
  { x: -0.8, z: -0.4, r: 7.6, top: TOWER.base, seed: 3, dome: 0 },
  { x: -12, z: -8, r: 4.5, top: 6, seed: 7, dome: 1.5 },
  { x: GATE.at.x + 1.2, z: GATE.at.z - 0.2, r: 6.4, top: GATE.base, seed: 11, dome: 0 },
  { x: GATE.at.x + 12, z: GATE.at.z - 9, r: 6, top: 9, seed: 17, dome: 2 },
]

export const FOOT = -3

export function onSpan(x: number, z: number): { s: number; off: number } {
  const dx = x - SPAN.from.x
  const dz = z - SPAN.from.z
  return { s: dx * SPAN.dir.x + dz * SPAN.dir.z, off: dx * SPAN.side.x + dz * SPAN.side.z }
}

export function clearChannel(x: number, z: number): number {
  const l = onSpan(x, z)
  const inside = BRIDGE.radius + 0.6 - Math.abs(l.s - BRIDGE.mid)
  return inside > 0 ? inside * (1 - smooth((Math.abs(l.off) - 7) / 6)) : 0
}

export function outline(k: Rock, a: number): number {
  const ca = Math.cos(a)
  const sa = Math.sin(a)
  const wobble = (fbm(ca * 1.1 + k.seed * 7, sa * 1.1 + k.seed * 3, 3) - 0.5) * k.r * 0.5
  return k.r + (k.dome ? wobble * 1.5 : Math.max(-0.5, wobble))
}

export function lid(k: Rock, x: number, z: number, t: number): number {
  const n = fbm(x * 0.25 + k.seed, z * 0.25) - 0.5
  if (k.dome) return k.top + k.dome * Math.sqrt(Math.max(0, 1 - t * t)) + n * 3 * (1 - t * 0.7)
  return k.top - 0.05 - (0.4 - n) * smooth((t - 0.85) / 0.15)
}

export const FIELD = { x0: -30, z0: -40, size: 100, n: 200 }

let heights: Float32Array | null = null

export function relief(): Float32Array {
  if (heights) return heights
  const raw = atob(RELIEF)
  heights = new Float32Array(raw.length / 2)
  for (let i = 0; i < heights.length; i++)
    heights[i] = (raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8)) / 500 - 20
  return heights
}

export function ground(x: number, z: number): number {
  const { x0, z0, size, n } = FIELD
  const u = clamp(((x - x0) / size) * n, 0, n - 0.001)
  const v = clamp(((z - z0) / size) * n, 0, n - 0.001)
  const i = Math.floor(u)
  const j = Math.floor(v)
  const h = relief()
  const k = j * (n + 1) + i
  const a = u - i
  const b = v - j
  const top = h[k] + (h[k + 1] - h[k]) * a
  const low = h[k + n + 1] + (h[k + n + 2] - h[k + n + 1]) * a
  return top + (low - top) * b
}
