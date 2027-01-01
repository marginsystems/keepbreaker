import { add, invert, rotate, sub, v3 } from './math.ts'
import type { Quat, V3 } from './math.ts'
import type { Bond, Stone } from './types.ts'

const GAP = 0.09
const CELL = 2.5

interface Probe {
  stone: Stone
  back: Quat
  reach: number
}

const key = (x: number, y: number, z: number): number => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512)

function inside(p: Probe, at: V3, grow: number): boolean {
  const l = rotate(p.back, sub(at, p.stone.at))
  const h = p.stone.half
  return Math.abs(l.x) < h.x + grow && Math.abs(l.y) < h.y + grow && Math.abs(l.z) < h.z + grow
}

const AXES: (keyof V3)[] = ['x', 'y', 'z']

interface Sample {
  at: V3
  back: V3
  area: number
}

function samples(p: Probe): Sample[] {
  const out: Sample[] = []
  const h = p.stone.half
  for (let k = 0; k < 3; k++) {
    const n = AXES[k]
    const u = AXES[(k + 1) % 3]
    const v = AXES[(k + 2) % 3]
    const nu = Math.max(2, Math.min(6, Math.round(h[u] * 5)))
    const nv = Math.max(2, Math.min(6, Math.round(h[v] * 5)))
    const area = (4 * h[u] * h[v]) / (nu * nv)
    for (const side of [-1, 1])
      for (let i = 0; i < nu; i++)
        for (let j = 0; j < nv; j++) {
          const l = v3()
          l[n] = side * (h[n] + GAP * 0.5)
          l[u] = (((i + 0.5) / nu) * 2 - 1) * h[u]
          l[v] = (((j + 0.5) / nv) * 2 - 1) * h[v]
          const at = add(p.stone.at, rotate(p.stone.turn, l))
          l[n] = side * Math.max(0, h[n] - 0.15)
          out.push({ at, back: add(p.stone.at, rotate(p.stone.turn, l)), area })
        }
  }
  return out
}

export function findBonds(stones: readonly Stone[]): Bond[] {
  const probes: Probe[] = stones.map((stone) => ({
    stone,
    back: invert(stone.turn),
    reach: Math.hypot(stone.half.x, stone.half.y, stone.half.z),
  }))
  const grid = new Map<number, number[]>()
  const span = (p: Probe, f: (k: number) => void): void => {
    const { at } = p.stone
    const r = p.reach + GAP
    for (let x = Math.floor((at.x - r) / CELL); x <= Math.floor((at.x + r) / CELL); x++)
      for (let y = Math.floor((at.y - r) / CELL); y <= Math.floor((at.y + r) / CELL); y++)
        for (let z = Math.floor((at.z - r) / CELL); z <= Math.floor((at.z + r) / CELL); z++) f(key(x, y, z))
  }
  probes.forEach((p, i) =>
    span(p, (k) => {
      const list = grid.get(k)
      if (list) list.push(i)
      else grid.set(k, [i])
    }),
  )
  const bonds: Bond[] = []
  const seen = new Int32Array(stones.length).fill(-1)
  probes.forEach((p, i) => {
    const near: number[] = []
    span(p, (k) => {
      for (const j of grid.get(k) ?? []) {
        if (j <= i || seen[j] === i) continue
        seen[j] = i
        const d = sub(probes[j].stone.at, p.stone.at)
        if (Math.hypot(d.x, d.y, d.z) < p.reach + probes[j].reach + GAP) near.push(j)
      }
    })
    if (!near.length) return
    near.sort((a, b) => a - b)
    const mine = samples(p)
    for (const j of near) {
      const q = probes[j]
      let area = 0
      let y = 0
      let sunk = 0
      let sunkY = 0
      for (const s of mine) {
        if (!inside(q, s.at, GAP)) continue
        if (inside(q, s.back, 0)) {
          sunk += s.area
          sunkY += s.at.y * s.area
        } else {
          area += s.area
          y += s.at.y * s.area
        }
      }
      if (sunk > area) {
        area = Math.max(area, sunk * 0.5)
        y = (sunkY / sunk) * area
      }
      if (area < 0.02) continue
      const mid = y / area
      const dy = q.stone.at.y - p.stone.at.y
      const lift = Math.min(Math.abs(mid - p.stone.at.y), Math.abs(q.stone.at.y - mid))
      const stacked =
        Math.abs(dy) > 0.12 && lift > Math.min(Math.abs(dy) * 0.3, Math.min(p.stone.half.y, q.stone.half.y) * 0.6)
      const rise = stacked ? Math.sign(dy) : 0
      bonds.push({ a: i, b: j, area: Math.min(area, 4), rise })
    }
  })
  return bonds
}
