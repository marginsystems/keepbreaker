import type { Frame } from './frame.ts'
import type { Support } from './support.ts'

export interface Loads {
  load: Float64Array
  mx: Float64Array
  mz: Float64Array
  seat: Float64Array
}

export function findLoads(f: Frame, sup: Support): Loads {
  const n = f.stones.length
  const L: Loads = {
    load: new Float64Array(n),
    mx: new Float64Array(n),
    mz: new Float64Array(n),
    seat: new Float64Array(n),
  }
  const rank = new Int32Array(n).fill(-1)
  sup.order.forEach((i, r) => {
    rank[i] = r
    const s = f.stones[i]
    L.load[i] = s.mass
    L.mx[i] = s.mass * s.at.x
    L.mz[i] = s.mass * s.at.z
    L.seat[i] = 4 * s.half.x * s.half.z
  })
  const give = (a: number, b: number, w: number): void => {
    L.load[b] += L.load[a] * w
    L.mx[b] += L.mx[a] * w
    L.mz[b] += L.mz[a] * w
  }
  for (let r = sup.order.length - 1; r >= 0; r--) {
    const a = sup.order[r]
    if (sup.from[a] < 0) continue
    let t = 0
    const below = (k: number): boolean => f.rise[k] < 0 && rank[f.next[k]] >= 0 && rank[f.next[k]] < r
    for (let k = f.start[a]; k < f.start[a + 1]; k++) if (below(k)) t += f.area[k]
    if (t <= 0) {
      give(a, sup.from[a], 1)
      continue
    }
    L.seat[a] = t
    for (let k = f.start[a]; k < f.start[a + 1]; k++) if (below(k)) give(a, f.next[k], f.area[k] / t)
  }
  return L
}
