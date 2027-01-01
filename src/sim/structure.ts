import { groups } from './frame.ts'
import type { Frame } from './frame.ts'
import { findLoads } from './load.ts'
import type { Loads } from './load.ts'
import { clamp, v3 } from './math.ts'
import type { V3 } from './math.ts'
import { bear, findCuts } from './section.ts'
import type { Bearing, Cut } from './section.ts'
import { findSupport } from './support.ts'
import type { Support } from './support.ts'

export interface Fall {
  stones: number[]
  crush: number[]
  pivot: V3
  dir: V3
  mass: number
  over: number
}

interface Verdict {
  loose: number[][]
  falls: Fall[]
}

export interface Structure {
  frame: Frame
  alive: Uint8Array
  wear: Float32Array
  strain: Float32Array
  support: Support
  loads: Loads
  cuts: Cut[]
  strength: Float32Array
  stressed: number[]
  dirty: boolean
  standing: number
}

const SAFETY = 3.8
const WEAKEST = 75
const TIP = 0.13

function weigh(f: Frame, alive: Uint8Array): { support: Support; loads: Loads } {
  const support = findSupport(f, alive)
  return { support, loads: findLoads(f, support) }
}

const local = (f: Frame, L: Loads, i: number): number =>
  L.load[i] / Math.max(L.seat[i], 2.4 * f.stones[i].half.x * f.stones[i].half.z)

export function createStructure(f: Frame, step: number): Structure {
  const n = f.stones.length
  const alive = new Uint8Array(n).fill(1)
  const { support, loads } = weigh(f, alive)
  const cuts = findCuts(f, step)
  const strength = new Float32Array(n)
  for (let i = 0; i < n; i++) strength[i] = Math.max(WEAKEST * 1.5, local(f, loads, i) * 4)
  for (const c of cuts) {
    const b = bear(f, loads, support, c)
    if (!b) continue
    let mean = 0
    for (const v of b.stress.values()) mean += v
    mean /= b.stress.size
    for (const i of c.stones) {
      const own = b.stress.get(i) ?? 0
      strength[i] = Math.max(WEAKEST, mean * SAFETY, own * 1.8) * (0.85 + 0.3 * f.stones[i].grain)
    }
  }
  const s: Structure = {
    frame: f,
    alive,
    wear: new Float32Array(n),
    strain: new Float32Array(n),
    support,
    loads,
    cuts,
    strength,
    stressed: [],
    dirty: false,
    standing: n,
  }
  measure(s)
  return s
}

export function remove(s: Structure, i: number): boolean {
  if (!s.alive[i] || s.frame.stones[i].anchored) return false
  s.alive[i] = 0
  s.strain[i] = 0
  s.standing--
  s.dirty = true
  return true
}

export function hurt(s: Structure, i: number, amount: number): void {
  if (!s.alive[i] || s.frame.stones[i].anchored) return
  s.wear[i] = Math.min(1, s.wear[i] + amount)
  s.dirty = true
}

const capacity = (s: Structure, i: number): number => s.strength[i] * (1 - 0.6 * s.wear[i])

function measure(s: Structure): Bearing[] {
  const f = s.frame
  const out: Bearing[] = []
  s.strain.fill(0)
  for (const i of s.support.order) {
    if (f.stones[i].part !== -1 || f.stones[i].anchored || s.support.held[i]) continue
    s.strain[i] = local(f, s.loads, i) / capacity(s, i)
  }
  for (const c of s.cuts) {
    const b = bear(f, s.loads, s.support, c)
    if (!b) continue
    out.push(b)
    for (const [i, v] of b.stress) s.strain[i] = Math.max(s.strain[i], v / capacity(s, i))
  }
  s.stressed = []
  for (let i = 0; i < s.strain.length; i++) if (s.strain[i] > 1) s.stressed.push(i)
  return out
}

function shed(s: Structure, loose: number[][]): void {
  for (let pass = 0; pass < 4; pass++) {
    const w = weigh(s.frame, s.alive)
    s.support = w.support
    s.loads = w.loads
    const lost: number[] = []
    for (let i = 0; i < s.alive.length; i++) if (s.alive[i] && w.support.reach[i] === Infinity) lost.push(i)
    if (!lost.length) return
    for (const i of lost) remove(s, i)
    loose.push(...groups(s.frame, lost))
  }
}

function tipping(b: Bearing): boolean {
  return b.weight > 60 && b.margin < TIP * Math.min(b.size, 6)
}

function topple(s: Structure, b: Bearing): Fall {
  const f = s.frame
  const dir = v3(b.lean.x, 0, b.lean.z)
  const back = Math.max(0.6, 0.22 * b.size)
  const pivot = v3(b.pivot.x - dir.x * back, b.cut.y - 0.3, b.pivot.z - dir.z * back)
  const crush = b.cut.stones.filter((i) => remove(s, i))
  const taken = b.cut.above.filter((i) => remove(s, i))
  const seen = new Set(taken)
  for (let h = 0; h < taken.length; h++) {
    const a = taken[h]
    for (let k = f.start[a]; k < f.start[a + 1]; k++) {
      const n = f.next[k]
      if (f.stones[n].part === -2 && !seen.has(n) && f.stones[n].at.y > b.cut.y && remove(s, n)) {
        seen.add(n)
        taken.push(n)
      }
    }
  }
  const parts = groups(f, taken).sort((p, q) => q.length - p.length)
  for (const g of parts.slice(1)) crush.push(...g)
  return { stones: parts[0] ?? [], crush, pivot, dir, mass: b.weight, over: -b.margin + back }
}

export function settle(s: Structure): Verdict {
  const v: Verdict = { loose: [], falls: [] }
  if (!s.dirty) return v
  shed(s, v.loose)
  const bearings = measure(s)
  const done = new Set<number>()
  for (const b of bearings) {
    if (done.has(b.cut.part) || !tipping(b)) continue
    done.add(b.cut.part)
    const fall = topple(s, b)
    if (fall.stones.length) v.falls.push(fall)
    else v.loose.push(...fall.crush.map((i) => [i]))
  }
  if (done.size) {
    shed(s, v.loose)
    measure(s)
  }
  s.dirty = false
  return v
}

export function grind(s: Structure, dt: number): number[] {
  const out: number[] = []
  for (const i of s.stressed) {
    if (!s.alive[i]) continue
    const over = clamp(s.strain[i] - 1, 0, 4)
    s.wear[i] += dt * (0.3 + over * 0.9)
    if (s.wear[i] >= 1 && remove(s, i)) out.push(i)
  }
  return out
}
