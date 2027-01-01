import { groups } from './frame.ts'
import type { Frame } from './frame.ts'
import { STEP, add, clamp, distance, length, scale, sub, unit, v3 } from './math.ts'
import type { V3 } from './math.ts'
import { touches } from './physics.ts'
import type { Touch } from './physics.ts'
import type { Dice } from './random.ts'
import { byCell, carry, centroid, discard, freeze, letGo, peel, soak, split, toWorld } from './rubble.ts'
import type { Chunk, Hinge, Rubble } from './rubble.ts'
import { SEA, ground } from './site.ts'
import type { SimEvent } from './types.ts'

export interface Blow {
  at: V3
  energy: number
  dir: V3
  wide?: boolean
}

export interface Budget {
  loose: number
  limit: number
}

interface Field {
  r: Rubble
  b: Budget
  dice: Dice
  events: SimEvent[]
  blows: Blow[]
  solidAt: (p: V3, part: number) => number
}

const singles = (ids: number[]): number[][] => ids.map((i) => [i])

export function crumble(f: Frame, ids: number[], whole: number, dice: Dice): number[][] {
  if (ids.length <= 3) return singles(ids)
  const out: number[][] = []
  for (const g of byCell(f, ids)) {
    if (g.length > 2 && dice() < whole) out.push(g)
    else out.push(...singles(g))
  }
  return out
}

export function slice(f: Frame, ids: number[], share: number): number[][] {
  let lo = Infinity
  let hi = -Infinity
  const mid = new Map<number, { y: number; n: number }>()
  for (const i of ids) {
    const s = f.stones[i]
    lo = Math.min(lo, s.at.y)
    hi = Math.max(hi, s.at.y)
    const m = mid.get(s.cell) ?? { y: 0, n: 0 }
    m.y += s.at.y
    m.n++
    mid.set(s.cell, m)
  }
  const cut = lo + (hi - lo) * share
  const up = (i: number): boolean => {
    const m = mid.get(f.stones[i].cell)
    return !!m && m.y / m.n > cut
  }
  return groups(f, ids, (a, b) => up(a) === up(b)).sort((p, q) => q.length - p.length)
}

const wholeShare = (b: Budget, k: number): number =>
  b.loose > b.limit * 0.7 ? 1 : b.loose > b.limit * 0.4 ? Math.max(k, 0.85) : k

function contacts(r: Rubble, ch: Chunk): Touch[] {
  const out: Touch[] = []
  for (const c of ch.colliders)
    for (const t of touches(r.physics, c)) {
      const o = r.chunkOf.get(t.other.handle)
      if (!o || o.mass > ch.mass * 0.2) out.push(t)
    }
  return out.sort((a, b) => b.impulse - a.impulse)
}

function shatter(F: Field, ch: Chunk, at: V3, jolt: number, all = false): void {
  const { r, b, dice } = F
  const f = r.frame
  const kick = (c: V3): V3 => {
    const k = clamp(jolt * 0.1, 0.2, 2) * dice(0.3, 1)
    return add(scale(unit(sub(c, at)), k), v3(dice(-0.4, 0.4), dice(0, 0.6), dice(-0.4, 0.4)))
  }
  if (ch.stones.length <= 14) {
    if (b.loose > b.limit) return
    const half = (i: number): boolean => f.stones[i].grain > 0.5
    const parts =
      jolt > 7 || ch.stones.length < 5 ? singles(ch.stones) : groups(f, ch.stones, (x, y) => half(x) === half(y))
    if (parts.length < 2) return
    b.loose += parts.length
    split(r, ch, parts, kick)
    return
  }
  if (ch.mass > 200 && !all) F.blows.push({ at: ch.p, energy: ch.mass * 4, dir: unit(ch.v), wide: true })
  const reach = clamp(3 + jolt * 0.8 + Math.cbrt(ch.mass) * 0.4, 4, 14)
  const near: number[] = []
  const rest: number[] = []
  for (const g of byCell(f, ch.stones)) {
    const d = distance(toWorld(ch, centroid(f, g).c), at)
    ;(all || d < reach * dice(0.7, 1.3) ? near : rest).push(...g)
  }
  if (!near.length) return
  const parts = crumble(f, near, wholeShare(b, 0.55), dice)
  for (const g of groups(f, rest)) {
    if (g.length > 40 && jolt > 4) parts.push(...shatterPlan(f, g, dice))
    else if (g.length > 60) parts.push(...slice(f, g, dice(0.4, 0.6)))
    else parts.push(g)
  }
  b.loose += parts.length
  for (const m of split(r, ch, parts, kick))
    if (m.stones.length < 200) m.body.setAngvel(add(ch.w, v3(dice(-1, 1), dice(-1, 1), dice(-1, 1))), true)
}

function shatterPlan(f: Frame, ids: number[], dice: Dice): number[][] {
  const seeds: V3[] = []
  const gap = clamp(Math.cbrt(ids.length) * 0.75, 3, 7)
  for (const i of ids) {
    const p = f.stones[i].at
    if (dice() < 0.3 && seeds.every((s) => distance(s, p) > gap)) seeds.push(p)
  }
  if (seeds.length < 2) return [ids]
  const owner = new Map<number, number>()
  const of = (i: number): number => {
    const c = f.stones[i].cell
    let o = owner.get(c)
    if (o === undefined) {
      let best = Infinity
      o = 0
      seeds.forEach((s, k) => {
        const d = distance(s, f.stones[i].at)
        if (d < best) {
          best = d
          o = k
        }
      })
      owner.set(c, o)
    }
    return o
  }
  return groups(f, ids, (a, b) => of(a) === of(b))
}

function tiltOf(ch: Chunk): number {
  const up = toWorld(ch, add(ch.origin, v3(0, 1, 0)))
  return Math.acos(clamp(up.y - ch.p.y, -1, 1))
}

function bend(F: Field, ch: Chunk): boolean {
  if (ch.stones.length < 200 || ch.breaks > 1) return false
  const { r, dice } = F
  if (tiltOf(ch) < (ch.breaks ? 1.25 : 0.85) + (ch.id % 5) * 0.03 || length(ch.w) < 0.3) return false
  const parts = slice(r.frame, ch.stones, ch.breaks ? dice(0.4, 0.6) : dice(0.28, 0.4))
  if (parts.length < 2) return false
  F.events.push({ type: 'crack', at: ch.p, strength: 1 })
  const hinge = ch.hinge
  const lower = parts.filter((g) => centroid(r.frame, g).c.y < ch.origin.y)[0]
  const hold = (ids: number[]): Hinge | null =>
    hinge && ids === lower
      ? { ...hinge, probes: ids.filter((_, k) => k % Math.max(1, Math.floor(ids.length / 120)) === 0) }
      : null
  for (const m of split(r, ch, parts, undefined, hold)) {
    if (m.hinge) continue
    m.body.setAngvel(scale(ch.w, m.origin.y > ch.origin.y ? 0.8 : 1.1), true)
  }
  return true
}

function flake(F: Field, ch: Chunk): void {
  const { r, b, dice } = F
  if (ch.stones.length < 60 || b.loose > b.limit * 0.7 || dice() > 0.05 || length(ch.w) < 0.2) return
  let pick = 0
  let low = Infinity
  for (let t = 0; t < 6; t++) {
    const k = Math.floor(dice() * ch.colliders.length)
    const y = r.frame.stones[(ch.owner.get(ch.colliders[k].handle) ?? [0])[0]].at.y
    if (y < low) {
      low = y
      pick = k
    }
  }
  const off = peel(r, ch, pick)
  if (ch.hinge) {
    const gone = new Set(off)
    ch.hinge.probes = ch.hinge.probes.filter((i) => !gone.has(i))
  }
  const parts = dice() < 0.4 ? [off] : singles(off)
  for (const g of parts) carry(r, ch, g, v3(dice(-1, 1), 0, dice(-1, 1)))
  b.loose += parts.length
}

function sweep(F: Field, ch: Chunk, h: Hinge): void {
  const S = F.r.frame.stones
  const part = S[ch.stones[0]].part
  let hits = 0
  let landed: V3 | null = null
  if (h.burst) {
    if (h.angle > h.release) {
      letGo(ch)
      F.events.push({ type: 'crack', at: ch.p, strength: 0.8 })
      shatter(F, ch, ch.p, 6, true)
    }
    return
  }
  for (const i of h.probes) {
    const p = toWorld(ch, S[i].at)
    if (p.y < ground(p.x, p.z) + 0.3 && h.angle > 0.3) landed ??= p
    if (hits < 2 && h.angle > 0.12 && F.solidAt(p, part) >= 0) {
      hits++
      const speed = h.spin * distance(p, h.pivot)
      F.blows.push({ at: p, energy: ch.mass * Math.max(3, speed) * 0.5, dir: unit(ch.v) })
      if (hits === 1) F.events.push({ type: 'impact', at: p, strength: Math.max(4, speed), mass: ch.mass * 0.2 })
    }
  }
  if (hits) {
    h.spin *= 1 - 0.02 * hits
    if (h.angle > 1.0 && F.blows.length) landed ??= F.blows[F.blows.length - 1].at
  }
  if (landed || h.angle > h.release) {
    letGo(ch)
    if (landed) {
      const speed = length(ch.v)
      F.events.push({ type: 'impact', at: landed, strength: speed, mass: ch.mass })
      shatter(F, ch, landed, Math.max(6, speed))
    }
  }
}

function sink(F: Field, ch: Chunk): boolean {
  const { r, dice } = F
  if (ch.p.y < SEA - 8) {
    discard(r, ch)
    return true
  }
  if (ch.wet) return true
  if (ch.p.y > SEA + (ch.stones.length > 14 ? ch.radius * 0.35 : 0.2)) return false
  const speed = length(ch.v)
  if (ch.mass > 3 || dice() < 0.3)
    F.events.push({
      type: 'splash',
      at: v3(ch.p.x, SEA, ch.p.z),
      strength: clamp(Math.cbrt(ch.mass) * speed * 0.012, 0.1, 3),
    })
  if (ch.stones.length > 6 && speed > 5) {
    const parts = ch.stones.length > 14 ? crumble(r.frame, ch.stones, wholeShare(F.b, 0.7), dice) : singles(ch.stones)
    for (const m of split(r, ch, parts)) soak(m)
    return true
  }
  soak(ch)
  return true
}

function tame(ch: Chunk): { now: V3; jolt: number } {
  const v = ch.body.linvel()
  let now = v3(v.x, v.y, v.z)
  const was = length(ch.v)
  const jolt = Math.min(length(sub(now, ch.v)), was + 0.5)
  const big = ch.stones.length > 14
  const limit = big ? Math.max(was, 2) + 0.3 : Math.max(was, 3) + 1
  const rise = big ? Math.max(ch.v.y, 0) + 0.2 : Math.max(ch.v.y, 6)
  if (length(now) > limit || now.y > rise) {
    if (length(now) > limit) now = scale(unit(now), limit)
    now = v3(now.x, Math.min(now.y, rise), now.z)
    ch.body.setLinvel(now, true)
  }
  const w = ch.body.angvel()
  const cap = ch.stones.length > 14 ? Math.max(1.5, length(ch.w) + 0.3) : 12
  if (length(w) > cap) ch.body.setAngvel(scale(unit(w), cap), true)
  return { now, jolt }
}

function collide(F: Field, ch: Chunk, now: V3, jolt: number): boolean {
  const { r, dice } = F
  const big = ch.stones.length > 14
  const energy = ch.mass * jolt
  const list = ch.stones.length > 1 || energy > 60 ? contacts(r, ch) : []
  if (big && !list.length) return false
  const at = list[0]?.at ?? ch.p
  ch.calm = 0.2
  if ((energy > 25 || (energy > 8 && dice() < 0.15)) && F.events.length < 12)
    F.events.push({ type: 'impact', at, strength: jolt, mass: ch.mass })
  const wall = list.find((t) => {
    const i = r.of.get(t.other.handle)
    return i !== undefined && !r.frame.stones[i].anchored
  })
  if (wall && energy > 60)
    F.blows.push({ at: wall.at, energy: big ? ch.mass * Math.max(jolt, length(ch.v) * 0.5) : energy, dir: unit(ch.v) })
  if (ch.stones.length === 1) return false
  const speed = length(ch.v)
  if (wall && big && ch.mass > 100) {
    ch.v = scale(ch.v, 0.9)
    ch.body.setLinvel(ch.v, true)
    ch.body.setAngvel(ch.w, true)
    ch.calm = 0.1
    if ((speed > 8 && tiltOf(ch) > 0.95) || (speed > 5 && ch.mass < 400) || tiltOf(ch) > 1.15)
      shatter(F, ch, wall.at, Math.max(5, speed * 0.8))
    return ch.gone
  }
  if (jolt > (big ? 4 : 5)) {
    ch.v = add(scale(ch.v, 0.5), scale(now, 0.5))
    shatter(F, ch, at, jolt)
  }
  return ch.gone
}

export function afterStep(F: Field): void {
  const { r } = F
  F.b.loose = r.chunks.length
  for (const ch of r.chunks) {
    if (ch.gone) continue
    if (ch.hinge) {
      if (Math.round(ch.age / STEP) % 3 === 0) sweep(F, ch, ch.hinge)
      if (!ch.gone && ch.hinge && !bend(F, ch)) flake(F, ch)
      continue
    }
    if (sink(F, ch) || ch.body.isSleeping()) continue
    const { now, jolt } = tame(ch)
    const big = ch.stones.length > 14
    if (ch.calm <= 0 && jolt > (big ? 1.2 : 3.5) && collide(F, ch, now, jolt)) continue
    const tired = ch.age > 5 ? 2 : 1
    const slow = length(now) < (big ? 1.5 : 0.6 * tired) && length(ch.w) < (big ? 0.4 : 1.5 * tired)
    ch.still = slow && ch.age > 0.5 ? ch.still + STEP : 0
    if (big) {
      if (ch.still > 0.4 || ch.age > 6) shatter(F, ch, ch.p, 8, true)
      else if (!bend(F, ch)) flake(F, ch)
    } else if (ch.still > 0.8 || (ch.age > 8 && length(now) < 2)) freeze(ch)
  }
}
