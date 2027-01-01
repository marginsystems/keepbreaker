import { GUN } from './cannon.ts'
import type { Shell } from './cannon.ts'
import { STEP, add, along, clamp, distance, scale, sub, unit, v3 } from './math.ts'
import type { V3 } from './math.ts'
import { dice } from './random.ts'
import type { Dice } from './random.ts'
import { BRIDGE, GATE, SHIP, SPAN, TOWER, onSpan } from './site.ts'
import type { Controls, SimEvent, Stone } from './types.ts'
import { burst, step } from './world.ts'
import type { World } from './world.ts'

export const RULES = {
  shot: 18,
  bombs: 2,
  hull: 5,
  flight: 4.5,
  grace: 4,
  resupply: 3,
  calibre: 0.72,
  tough: 1.8,
  powder: 2.5,
}

export type PostKind = 'powder' | 'battery'
export type Outcome = 'fighting' | 'won' | 'sunk' | 'spent'

export interface Post {
  kind: PostKind
  at: V3
  out: V3
  hold: number[]
  alive: boolean
  wait: number
  fuse: number
}

export interface Fireball {
  id: number
  from: V3
  to: V3
  p: V3
  age: number
  chased: boolean
}

export interface Goal {
  name: string
  at: V3
  stones: number[]
  left: number
  done: boolean
}

export type BattleEvent =
  | { type: 'powder'; at: V3; out: V3 }
  | { type: 'silenced'; at: V3; out: V3 }
  | { type: 'lob'; at: V3 }
  | { type: 'caught'; at: V3 }
  | { type: 'struck'; at: V3 }
  | { type: 'goal'; at: V3; name: string }
  | { type: 'chain'; at: V3; count: number }
  | { type: 'empty'; at: V3 }
  | { type: 'end'; at: V3; outcome: Outcome }

export interface Battle {
  posts: Post[]
  balls: Fireball[]
  goals: Goal[]
  shot: number
  bombs: number
  hull: number
  score: number
  caught: number
  clock: number
  live: boolean
  outcome: Outcome
  over: number
  quiet: number
  chain: number
  chainAt: V3
  chainWait: number
  seen: number
  fired: number
  dice: Dice
  events: BattleEvent[]
}

const HOME = v3(SHIP.x, SHIP.deck + 1, SHIP.z)

function ring(cx: number, cz: number, turn: number, r: number, y: number): { at: V3; out: V3 } {
  const a = Math.atan2(SHIP.z - cz, SHIP.x - cx) + turn
  const out = v3(Math.cos(a), 0, Math.sin(a))
  return { at: v3(cx + out.x * r, y, cz + out.z * r), out }
}

function span(s: number, y: number, off: number): { at: V3; out: V3 } {
  return { at: SPAN.at(s, y, off), out: SPAN.side }
}

function post(w: World, kind: PostKind, spot: { at: V3; out: V3 }, wait = 0): Post {
  const inner = along(spot.at, spot.out, -1.6)
  const hold = w.frame.stones
    .map((s, i) => ({ i, d: distance(s.at, inner) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 8)
    .map((h) => h.i)
  return { kind, ...spot, hold, alive: true, wait, fuse: -1 }
}

function goal(w: World, name: string, at: V3, keep: (s: Stone) => boolean): Goal {
  const stones: number[] = []
  w.frame.stones.forEach((s, i) => {
    if (!s.anchored && keep(s)) stones.push(i)
  })
  return { name, at, stones, left: 1, done: false }
}

export function createBattle(w: World, seed: number): Battle {
  const b: Battle = {
    posts: [
      post(w, 'powder', ring(TOWER.x, TOWER.z, -0.4, 6.1, 16)),
      post(w, 'powder', span(BRIDGE.mid + BRIDGE.radius + 1.2, 13, 3.3)),
      post(w, 'powder', ring(GATE.at.x, GATE.at.z, -0.6, 4.8, 15.2)),
      post(w, 'battery', ring(TOWER.x, TOWER.z, 0.25, 5.8, 27), 0),
      post(w, 'battery', span(BRIDGE.mid + 4, 19.2, 3), 5),
      post(w, 'battery', ring(GATE.at.x, GATE.at.z, 0.4, 4.7, 22.5), 9),
    ],
    balls: [],
    goals: [
      goal(w, 'The keep', v3(TOWER.x, 30, TOWER.z), (s) => s.part === 0 && s.at.y > 30),
      goal(
        w,
        'The bridge',
        SPAN.at(BRIDGE.mid, 18),
        (s) => s.part === -1 && Math.abs(onSpan(s.at.x, s.at.z).s - BRIDGE.mid) < 5,
      ),
      goal(w, 'The gate tower', v3(GATE.at.x, 24, GATE.at.z), (s) => s.part === 1 && s.at.y > 23),
    ],
    shot: RULES.shot,
    bombs: RULES.bombs,
    hull: RULES.hull,
    score: 0,
    caught: 0,
    clock: 0,
    live: false,
    outcome: 'fighting',
    over: 0,
    quiet: 0,
    chain: 0,
    chainAt: v3(),
    chainWait: 0,
    seen: w.structure.standing,
    fired: 0,
    dice: dice(seed * 7919 + 13),
    events: [],
  }
  w.steer = (s) => steer(w, b, s)
  w.calibre = RULES.calibre
  const st = w.structure.strength
  for (let i = 0; i < st.length; i++) st[i] *= RULES.tough
  return b
}

export function arc(f: Fireball, age: number): V3 {
  const u = clamp(age / RULES.flight)
  const d = sub(f.to, f.from)
  const p = along(f.from, d, u)
  const bow = 4 * u * (1 - u)
  const side = (f.id % 2 ? 0.12 : -0.12) * bow
  return v3(p.x - d.z * side, p.y + 9 * bow, p.z + d.x * side)
}

function steer(w: World, b: Battle, s: Shell): boolean {
  const f = s.chase === undefined ? undefined : b.balls.find((x) => x.id === s.chase)
  if (!f) {
    s.chase = undefined
    const next = along(s.p, s.v, STEP)
    const p = b.posts.find((q) => q.alive && distance(q.at, next) < 2)
    if (!p) return true
    const dir = unit(s.v)
    const stones = burst(w, along(p.at, p.out, -1.8), dir, GUN.blast * w.calibre * (s.heavy ? 1.5 : 1))
    w.events.push({ type: 'blast', at: p.at, dir, normal: p.out, stones })
    destroy(w, b, p, true)
    return false
  }
  s.age += STEP
  const d = sub(f.p, s.p)
  const far = Math.hypot(d.x, d.y, d.z)
  const move = 170 * STEP
  if (far > move + 1.2) {
    s.v = scale(d, 170 / far)
    s.p = along(s.p, d, move / far)
    return true
  }
  b.balls = b.balls.filter((x) => x !== f)
  b.caught++
  b.score += 200
  if (b.caught % 3 === 0) b.shot += 1
  b.events.push({ type: 'caught', at: f.p })
  return false
}

function destroy(w: World, b: Battle, p: Post, direct: boolean): void {
  if (!p.alive) return
  p.alive = false
  if (p.kind === 'powder') {
    burst(w, along(p.at, p.out, -1.8), scale(p.out, -1), RULES.powder)
    b.score += direct ? 500 : 250
    b.events.push({ type: 'powder', at: p.at, out: p.out })
    for (const q of b.posts) if (q.alive && q.fuse < 0 && distance(q.at, p.at) < 8) q.fuse = 0.25
  } else {
    b.score += 400
    if (direct) b.bombs++
    b.events.push({ type: 'silenced', at: p.at, out: p.out })
  }
}

function finish(b: Battle, outcome: Outcome): void {
  if (b.outcome !== 'fighting') return
  b.outcome = outcome
  if (outcome === 'won') {
    b.score += b.shot * 150 + b.bombs * 300 + b.hull * 400 + Math.max(0, Math.round(150 - b.clock)) * 20
    b.balls = []
  }
  b.events.push({ type: 'end', at: HOME, outcome })
}

function orders(w: World, b: Battle, c: Controls): Controls {
  if (b.outcome !== 'fighting') return { aim: c.aim, fire: false }
  if (!c.fire || !c.aim || w.reload > STEP) return { aim: c.aim, fire: false }
  const f = c.chase === undefined ? undefined : b.balls.find((x) => x.id === c.chase && !x.chased)
  if (f) {
    f.chased = true
    return { aim: f.p, fire: true, chase: f.id }
  }
  if (c.heavy && b.bombs > 0) {
    b.bombs--
    return { aim: c.aim, fire: true, heavy: true }
  }
  if (b.shot > 0) {
    b.shot--
    return { aim: c.aim, fire: true }
  }
  if (b.bombs > 0) {
    b.bombs--
    return { aim: c.aim, fire: true, heavy: true }
  }
  b.events.push({ type: 'empty', at: GUN.muzzle })
  return { aim: c.aim, fire: false }
}

function defend(w: World, b: Battle): void {
  for (const p of b.posts) {
    if (!p.alive) continue
    if (p.fuse >= 0) {
      p.fuse -= STEP
      if (p.fuse < 0) destroy(w, b, p, false)
      continue
    }
    if (p.hold.filter((i) => w.structure.alive[i]).length < 4) {
      p.fuse = p.kind === 'powder' ? 0.3 : 0.05
      continue
    }
    if (p.kind !== 'battery' || !b.live || b.clock < RULES.grace) continue
    p.wait -= STEP
    if (p.wait > 0) continue
    p.wait = b.dice(11, 15) - Math.min(3, b.clock / 30)
    const from = add(along(p.at, p.out, 1.5), v3(0, 1, 0))
    const to = add(HOME, v3(b.dice(-2, 2), 0, b.dice(-1, 1)))
    b.balls.push({ id: b.fired++, from, to, p: from, age: 0, chased: false })
    b.events.push({ type: 'lob', at: from })
  }
  b.balls = b.balls.filter((f) => {
    f.age += STEP
    f.p = arc(f, f.age)
    if (f.age < RULES.flight) return true
    b.hull = Math.max(0, b.hull - 1)
    b.events.push({ type: 'struck', at: f.to })
    return false
  })
  if (b.hull === 0) finish(b, 'sunk')
}

function tally(w: World, b: Battle): void {
  const lost = b.seen - w.structure.standing
  b.seen = w.structure.standing
  if (lost > 0) {
    b.score += lost * 5
    b.chain += lost
    b.chainWait = 1.2
    b.quiet = 0
  } else {
    b.quiet += STEP
    b.chainWait -= STEP
    if (b.chainWait <= 0 && b.chain > 0) {
      if (b.chain >= 150) {
        b.score += b.chain * 3
        b.events.push({ type: 'chain', at: b.chainAt, count: b.chain })
      }
      b.chain = 0
    }
  }
  if (lost > 0 || w.tick % 15 === 0)
    for (const g of b.goals) {
      if (g.done) continue
      let n = 0
      for (const i of g.stones) n += w.structure.alive[i]
      g.left = n / g.stones.length
      if (g.left < 0.4) {
        g.done = true
        b.score += 2000
        b.shot += RULES.resupply
        b.events.push({ type: 'goal', at: g.at, name: g.name })
      }
    }
  if (b.goals.every((g) => g.done)) finish(b, 'won')
  const busy = w.shells.length > 0 || w.structure.stressed.length > 0 || b.posts.some((p) => p.alive && p.fuse >= 0)
  if (busy) b.quiet = Math.min(b.quiet, 1)
  if (b.shot === 0 && b.bombs === 0 && b.quiet > 5) finish(b, 'spent')
}

export function fight(w: World, b: Battle, c: Controls): SimEvent[] {
  b.events = []
  const heavy = new Set(w.shells.filter((s) => s.heavy).map((s) => s.id))
  const before = w.shells
  const events = step(w, orders(w, b, c))
  if (b.outcome !== 'fighting') {
    b.over += STEP
    return events
  }
  const big = before.some((s) => heavy.has(s.id) && !w.shells.includes(s))
  for (const e of events) {
    if (e.type === 'fire') b.live = true
    if (e.type === 'topple' || e.type === 'blast') b.chainAt = e.at
    if (e.type !== 'blast' && e.type !== 'miss') continue
    for (const p of b.posts) if (p.alive && distance(p.at, e.at) < (big ? 5 : 3.5)) destroy(w, b, p, true)
  }
  b.clock += STEP
  if (b.clock > 12) b.live = true
  defend(w, b)
  tally(w, b)
  return events
}

export function stars(b: Battle): number {
  if (b.outcome !== 'won') return 0
  return b.score >= 34500 ? 3 : b.score >= 30000 ? 2 : 1
}

export function aimAt(b: Battle, from: V3, dir: V3, reach: number): { at: V3; chase?: number } | null {
  let best: { at: V3; chase?: number } | null = null
  let miss = 1
  const test = (at: V3, size: number, chaseId?: number): void => {
    const d = sub(at, from)
    const t = d.x * dir.x + d.y * dir.y + d.z * dir.z
    if (t <= 0 || t > reach + 3) return
    const off = distance(along(from, dir, t), at) / Math.max(size, t * 0.022)
    if (off < miss) {
      miss = off
      best = { at, chase: chaseId }
    }
  }
  for (const f of b.balls) if (!f.chased) test(f.p, Math.max(2.5, distance(f.p, from) * 0.06), f.id)
  if (best) return best
  for (const p of b.posts) if (p.alive) test(p.at, 2.2)
  return best
}
