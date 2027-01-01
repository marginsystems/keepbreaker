import type { Frame } from './frame.ts'
import type { Arch, Stuff } from './types.ts'

const SPAN: Record<Stuff, number> = { stone: 1, dark: 1, trim: 1, timber: 0.4, slate: 0.5, iron: 0.3 }
const REACH = 2.6

export interface Support {
  reach: Float32Array
  from: Int32Array
  order: number[]
  held: Uint8Array
}

class Heap {
  keys: number[] = []
  vals: number[] = []
  push(k: number, v: number): void {
    let i = this.keys.length
    this.keys.push(k)
    this.vals.push(v)
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.keys[p] <= k) break
      this.keys[i] = this.keys[p]
      this.vals[i] = this.vals[p]
      i = p
    }
    this.keys[i] = k
    this.vals[i] = v
  }
  pop(): number {
    const top = this.vals[0]
    const k = this.keys.pop() ?? 0
    const v = this.vals.pop() ?? 0
    const n = this.keys.length
    if (n > 0) {
      let i = 0
      for (;;) {
        let c = i * 2 + 1
        if (c >= n) break
        if (c + 1 < n && this.keys[c + 1] < this.keys[c]) c++
        if (this.keys[c] >= k) break
        this.keys[i] = this.keys[c]
        this.vals[i] = this.vals[c]
        i = c
      }
      this.keys[i] = k
      this.vals[i] = v
    }
    return top
  }
}

function rooted(f: Frame, alive: Uint8Array, start: number): boolean {
  const seen = new Set([start])
  const q = [start]
  for (let h = 0; h < q.length; h++) {
    const i = q[h]
    if (f.stones[i].anchored) return true
    for (let k = f.start[i]; k < f.start[i + 1]; k++) {
      const b = f.next[k]
      if (!alive[b] || seen.has(b) || f.inArch[b] >= 0) continue
      if (f.stones[b].at.y > f.stones[i].at.y - 0.15) continue
      seen.add(b)
      q.push(b)
    }
  }
  return false
}

function archHolds(f: Frame, alive: Uint8Array, a: Arch): boolean {
  const footed = (feet: number[]): boolean => feet.some((i) => alive[i] && rooted(f, alive, i))
  if (!footed(a.left) || !footed(a.right)) return false
  const width = (ids: number[], live: boolean): number =>
    ids.reduce((t, i) => t + (!live || alive[i] ? f.stones[i].half.z : 0), 0)
  let weak = 0
  for (const s of a.slices) {
    const share = width(s, true) / width(s, false)
    if (share < 0.25) return false
    if (share < 0.75) weak++
  }
  return weak < 4
}

function cost(f: Frame, reach: number, a: number, k: number): number {
  const A = f.stones[a]
  const B = f.stones[f.next[k]]
  const flat = Math.hypot(A.at.x - B.at.x, A.at.z - B.at.z)
  const span = SPAN[B.stuff]
  if (f.rise[k] > 0) {
    const b = f.next[k]
    if (f.inArch[a] >= 0 || f.inArch[b] >= 0) return reach + flat * 1.3
    const share = Math.min(1, f.share[k] / 0.8)
    const soft = A.stuff === 'timber' && B.stuff !== 'timber' ? 2 : 0
    const climb = flat * (1 - share) * 2 * span - 0.35 * share
    return Math.max(0, reach + climb) + soft
  }
  if (f.rise[k] === 0) return reach + Math.max(0.2, flat) * span
  return reach + (flat + 1.5) * span * 1.5
}

export function findSupport(f: Frame, alive: Uint8Array): Support {
  const n = f.stones.length
  const reach = new Float32Array(n).fill(Infinity)
  const from = new Int32Array(n).fill(-1)
  const held = new Uint8Array(n)
  const order: number[] = []
  const heap = new Heap()
  const seed = (i: number, r: number, parent: number): void => {
    reach[i] = r
    from[i] = parent
    heap.push(r + f.stones[i].at.y * 1e-3, i)
  }
  for (let i = 0; i < n; i++) if (alive[i] && f.stones[i].anchored) seed(i, 0, -1)
  const broken = f.arches.map((a) => {
    if (!archHolds(f, alive, a)) return true
    for (const i of a.ring) held[i] = alive[i]
    return false
  })
  const done = new Uint8Array(n)
  while (heap.keys.length) {
    const a = heap.pop()
    if (done[a]) continue
    done[a] = 1
    order.push(a)
    for (let k = f.start[a]; k < f.start[a + 1]; k++) {
      const b = f.next[k]
      if (!alive[b] || done[b]) continue
      let r = held[b] ? 0 : cost(f, reach[a], a, k)
      if (f.over[b] >= 0 && broken[f.over[b]]) {
        const A = f.stones[a].at
        const B = f.stones[b].at
        r = Math.max(r, reach[a] + Math.hypot(A.x - B.x, A.z - B.z) * 2.2 + 0.15)
      }
      r = Math.fround(r)
      if (r <= REACH && r < reach[b]) seed(b, r, a)
    }
  }
  return { reach, from, order, held }
}
