import { invert, rotate, sub, v3 } from './math.ts'
import type { Arch, Masonry, Stone } from './types.ts'

export interface Frame {
  stones: readonly Stone[]
  start: Int32Array
  next: Int32Array
  area: Float32Array
  rise: Int8Array
  order: Int32Array
  arches: readonly Arch[]
  inArch: Int16Array
  over: Int16Array
  share: Float32Array
}

function overlap(a: Stone, b: Stone): number {
  const d = rotate(invert(a.turn), sub(b.at, a.at))
  const bx = rotate(invert(a.turn), rotate(b.turn, v3(b.half.x, 0, 0)))
  const bz = rotate(invert(a.turn), rotate(b.turn, v3(0, 0, b.half.z)))
  const ex = Math.abs(bx.x) + Math.abs(bz.x)
  const ez = Math.abs(bx.z) + Math.abs(bz.z)
  const ox = Math.max(0, Math.min(a.half.x, d.x + ex) - Math.max(-a.half.x, d.x - ex))
  const oz = Math.max(0, Math.min(a.half.z, d.z + ez) - Math.max(-a.half.z, d.z - ez))
  return Math.min(1, (ox * oz) / (4 * Math.min(a.half.x * a.half.z, ex * ez)))
}

export function createFrame(m: Masonry): Frame {
  const n = m.stones.length
  const start = new Int32Array(n + 1)
  for (const b of m.bonds) {
    start[b.a + 1]++
    start[b.b + 1]++
  }
  for (let i = 0; i < n; i++) start[i + 1] += start[i]
  const fill = start.slice(0, n)
  const next = new Int32Array(m.bonds.length * 2)
  const area = new Float32Array(next.length)
  const rise = new Int8Array(next.length)
  for (const b of m.bonds) {
    let k = fill[b.a]++
    next[k] = b.b
    area[k] = b.area
    rise[k] = b.rise
    k = fill[b.b]++
    next[k] = b.a
    area[k] = b.area
    rise[k] = -b.rise
  }
  const order = Int32Array.from(m.stones.keys()).sort((a, b) => m.stones[a].at.y - m.stones[b].at.y || a - b)
  const inArch = new Int16Array(n).fill(-1)
  const over = new Int16Array(n).fill(-1)
  m.arches.forEach((a, i) => {
    a.ring.forEach((s) => (inArch[s] = i))
    a.load.forEach((s) => (over[s] = i))
  })
  const share = new Float32Array(next.length)
  for (let i = 0; i < n; i++)
    for (let k = start[i]; k < start[i + 1]; k++) share[k] = overlap(m.stones[i], m.stones[next[k]])
  return { stones: m.stones, start, next, area, rise, order, arches: m.arches, inArch, over, share }
}

export function groups(f: Frame, members: ArrayLike<number>, keep?: (a: number, b: number) => boolean): number[][] {
  const mark = new Set<number>(Array.from(members))
  const out: number[][] = []
  for (let i = 0; i < members.length; i++) {
    const s = members[i]
    if (!mark.delete(s)) continue
    const g = [s]
    for (let h = 0; h < g.length; h++) {
      const a = g[h]
      for (let k = f.start[a]; k < f.start[a + 1]; k++) {
        const b = f.next[k]
        if (mark.has(b) && (!keep || keep(a, b))) {
          mark.delete(b)
          g.push(b)
        }
      }
    }
    out.push(g)
  }
  return out
}
