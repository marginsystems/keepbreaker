import { GUN, aimVelocity, fly, trace } from './cannon.ts'
import type { Shell } from './cannon.ts'
import { buildCastle } from './castle.ts'
import { afterStep, crumble, slice } from './fracture.ts'
import type { Blow, Budget } from './fracture.ts'
import { createFrame, groups } from './frame.ts'
import type { Frame } from './frame.ts'
import { STEP, add, along, clamp, distance, scale, sub, unit, v3 } from './math.ts'
import type { V3 } from './math.ts'
import { createPhysics } from './physics.ts'
import type { Hit } from './physics.ts'
import { dice } from './random.ts'
import type { Dice } from './random.ts'
import { createRubble, drive, drop, makeHinge, read, split, toWorld } from './rubble.ts'
import type { Chunk, Rubble } from './rubble.ts'
import { BRIDGE, SPAN, TOWER, onSpan } from './site.ts'
import { createStructure, grind, hurt, remove, settle } from './structure.ts'
import type { Fall, Structure } from './structure.ts'
import type { Controls, SimEvent } from './types.ts'

export { STEP }
export { prepare } from './physics.ts'

export interface World {
  tick: number
  seconds: number
  frame: Frame
  structure: Structure
  rubble: Rubble
  shells: Shell[]
  reload: number
  shots: number
  falls: number
  aim: V3
  dice: Dice
  budget: Budget
  cells: Map<number, number[]>
  events: SimEvent[]
  wait: number
  shock: number
  steer: ((s: Shell) => boolean) | null
  calibre: number
}

let shared: Frame | null = null

export function createWorld(seed: number): World {
  shared ??= createFrame(buildCastle())
  const physics = createPhysics()
  const rubble = createRubble(physics, shared)
  physics.world.step()
  return {
    tick: 0,
    seconds: 0,
    frame: shared,
    structure: createStructure(shared, TOWER.course),
    rubble,
    shells: [],
    reload: 0,
    shots: 0,
    falls: 0,
    aim: v3(0, 20, 0),
    dice: dice(seed),
    budget: { loose: 0, limit: 700 },
    cells: index(shared),
    events: [],
    wait: 0,
    shock: 0,
    steer: null,
    calibre: 1,
  }
}

const cellKey = (x: number, y: number, z: number): number =>
  ((Math.floor(x) + 200) * 400 + Math.floor(y) + 100) * 400 + Math.floor(z) + 200

function index(f: Frame): Map<number, number[]> {
  const m = new Map<number, number[]>()
  f.stones.forEach((s, i) => {
    const k = cellKey(s.at.x, s.at.y, s.at.z)
    const l = m.get(k)
    if (l) l.push(i)
    else m.set(k, [i])
  })
  return m
}

function solidAt(w: World, p: V3, part: number): number {
  for (let dx = -2; dx <= 2; dx++)
    for (let dy = -2; dy <= 2; dy++)
      for (let dz = -2; dz <= 2; dz++)
        for (const i of w.cells.get(cellKey(p.x + dx, p.y + dy, p.z + dz)) ?? []) {
          const s = w.frame.stones[i]
          if (!w.structure.alive[i] || s.anchored || s.part === part || s.part === -2) continue
          if (distance(s.at, p) < 1.1) return i
        }
  return -1
}

export function dispose(w: World): void {
  w.rubble.physics.world.free()
}

const jitter = (w: World, k: number): V3 => v3(w.dice(-k, k), w.dice(-k, k), w.dice(-k, k))

function near(w: World, at: V3, r: number): { i: number; d: number }[] {
  const out: { i: number; d: number }[] = []
  const S = w.frame.stones
  for (let i = 0; i < S.length; i++) {
    if (!w.structure.alive[i]) continue
    const d = distance(S[i].at, at)
    if (d < r) out.push({ i, d })
  }
  return out
}

function toughness(w: World, i: number): number {
  const t = w.frame.stones[i].stuff
  if (w.frame.inArch[i] >= 0) return 0.5
  return t === 'slate' || t === 'timber' ? 1.5 : t === 'dark' ? 0.9 : 1
}

function knock(w: World, at: V3, dir: V3, radius: number, push: number, core: number): number {
  const S = w.frame.stones
  let n = 0
  for (const { i, d } of near(w, at, radius * 2.7)) {
    const s = S[i]
    const r =
      radius *
      toughness(w, i) *
      (0.8 + 0.4 * s.grain) *
      (1 + (w.frame.inArch[i] >= 0 ? 1.6 : 0.5) * w.structure.wear[i])
    if (d < r) {
      if (!remove(w.structure, i)) continue
      n++
      const out = unit(sub(s.at, at))
      const k = push * (1.2 - (0.7 * d) / r) * w.dice(0.6, 1.3)
      const inward = w.dice() < core ? 0.9 : -0.5
      const v = add(add(scale(out, k), scale(dir, k * inward)), v3(0, k * 0.3, 0))
      drop(w.rubble, [i], v, jitter(w, 6))
    } else if (d < r * 2) hurt(w.structure, i, 0.6 * (1 - (d - r) / r))
  }
  return n
}

function strike(w: World, ch: Chunk, at: V3, dir: V3, k = 1): void {
  const S = w.frame.stones
  if (ch.hinge) return
  if (ch.stones.length === 1) {
    ch.body.setLinvel(add(ch.v, scale(dir, 8)), true)
    return
  }
  const hit: number[] = []
  const rest: number[] = []
  for (const i of ch.stones) (distance(toWorld(ch, S[i].at), at) < GUN.blast * 1.6 * k ? hit : rest).push(i)
  if (!hit.length) return
  const parts = [...hit.map((i) => [i]), ...groups(w.frame, rest)]
  split(w.rubble, ch, parts, (c, m) => (m < 6 ? add(scale(dir, 6), scale(unit(sub(c, at)), 5)) : v3()))
}

function shove(w: World, at: V3, reach: number, push: number): void {
  for (const c of w.rubble.chunks) {
    if (c.gone || c.hinge || c.age === 0 || c.mass > 40) continue
    const d = distance(c.p, at)
    if (d >= reach) continue
    const v = add(c.body.linvel(), add(scale(unit(sub(c.p, at)), push * (1 - d / reach)), v3(0, 3, 0)))
    const fast = Math.hypot(v.x, v.y, v.z)
    c.body.setLinvel(w.calibre < 1 && fast > 12 ? scale(v, 12 / fast) : v, true)
  }
}

export function burst(w: World, at: V3, dir: V3, radius: number): number {
  const n = knock(w, at, dir, radius, 9, 0.25)
  shove(w, at, radius * 3, 6)
  return n
}

function blast(w: World, hit: Hit, dir: V3, k: number): void {
  const ch = w.rubble.chunkOf.get(hit.collider)
  const fixed = w.rubble.of.has(hit.collider)
  if (ch) strike(w, ch, hit.at, dir, k)
  const core = along(along(hit.at, hit.normal, -0.7), dir, 0.3)
  const n = knock(w, core, dir, (fixed || ch ? GUN.blast : GUN.blast * 0.7) * k, 14 * k, 0.3)
  shove(w, hit.at, 6 * k, 8 * k)
  if (fixed || ch || n) w.events.push({ type: 'blast', at: hit.at, dir, normal: hit.normal, stones: n })
  else w.events.push({ type: 'miss', at: hit.at, water: false })
}

function dropSpan(w: World, ids: number[]): void {
  const S = w.frame.stones
  const s = (i: number): number => onSpan(S[i].at.x, S[i].at.z).s
  const cuts = [BRIDGE.mid - w.dice(2, 4), BRIDGE.mid + w.dice(1.5, 3.5)]
  const of = (i: number): number => cuts.filter((x) => s(i) > x).length
  for (const g of groups(w.frame, ids, (a, b) => of(a) === of(b))) {
    const k = of(g[0])
    const inward = k === 0 ? 1 : k === 2 ? -1 : 0
    if (inward && g.length > 14) {
      const edge = g.reduce((m, i) => (s(i) * inward < s(m) * inward ? i : m), g[0])
      const low = Math.min(...g.map((i) => S[i].at.y))
      const pivot = SPAN.at(s(edge), low)
      const hinge = makeHinge(w.frame, g, pivot, scale(SPAN.dir, inward), 6, 1.1)
      hinge.spin = 0.3
      hinge.arm = 5
      hinge.burst = true
      drop(w.rubble, g, v3(), v3(), hinge)
    } else {
      for (const part of crumble(w.frame, g, 0.85, w.dice))
        drop(w.rubble, part, add(v3(0, -2.5, 0), jitter(w, 0.6)), jitter(w, 0.8)).calm = 0.6
    }
  }
  w.events.push({ type: 'crack', at: S[ids[0]].at, strength: 1 })
  w.events.push({
    type: 'topple',
    at: S[ids[Math.floor(ids.length / 2)]].at,
    mass: ids.reduce((t, i) => t + S[i].mass, 0),
    dir: v3(0, -1, 0),
  })
}

function release(w: World, ids: number[]): void {
  if (ids.length > 40 && w.frame.stones[ids[0]].part === -1) return dropSpan(w, ids)
  const room = w.budget.loose < w.budget.limit
  const parts = ids.length > 80 ? slice(w.frame, ids, w.dice(0.4, 0.6)) : crumble(w.frame, ids, room ? 0.55 : 1, w.dice)
  for (const g of parts) {
    const c = w.frame.stones[g[0]].at
    const out = unit(v3(c.x - TOWER.x, 0, c.z - TOWER.z))
    const k = g.length > 20 ? 0.2 : 0.8
    drop(w.rubble, g, add(scale(out, k * w.dice(0.2, 1.2)), jitter(w, 0.4)), jitter(w, g.length > 20 ? 0.15 : 1.2))
  }
  w.budget.loose += parts.length
  if (ids.length > 8)
    w.events.push({ type: 'crack', at: w.frame.stones[ids[0]].at, strength: clamp(ids.length / 60, 0.3, 1) })
}

function topple(w: World, f: Fall): void {
  for (const i of f.crush) {
    const s = w.frame.stones[i]
    const out = unit(v3(s.at.x - f.pivot.x, 0, s.at.z - f.pivot.z))
    drop(w.rubble, [i], add(scale(out, w.dice(1, 4)), v3(0, w.dice(0, 2), 0)), jitter(w, 3))
  }
  clearStump(w, f)
  const hinge = makeHinge(w.frame, f.stones, f.pivot, f.dir, f.over, f.stones.length > 200 ? 1.25 : 0.5)
  const ch = drop(w.rubble, f.stones, v3(), v3(), hinge)
  w.falls++
  w.events.push({ type: 'topple', at: ch.p, mass: f.mass, dir: f.dir })
  w.events.push({ type: 'crack', at: f.pivot, strength: 1 })
}

function clearStump(w: World, f: Fall): void {
  const S = w.frame.stones
  const part = S[f.stones[0]].part
  for (let i = 0; i < S.length; i++) {
    const s = S[i]
    if (!w.structure.alive[i] || s.part !== part || s.at.y < f.pivot.y - 4) continue
    const ahead = (s.at.x - f.pivot.x) * f.dir.x + (s.at.z - f.pivot.z) * f.dir.z
    const depth = f.pivot.y - s.at.y
    if (depth < Math.max(0.5, ahead * 1.1 + 0.8) + s.grain * 0.8 && remove(w.structure, i))
      drop(w.rubble, [i], add(scale(f.dir, w.dice(1, 3)), jitter(w, 1)), jitter(w, 2))
  }
}

function struck(w: World, b: Blow): void {
  const r = clamp(Math.cbrt(b.energy) * 0.3, 0.9, 4.5)
  const l = onSpan(b.at.x, b.at.z)
  const reachOut = b.wide ? 8 : 5
  if (
    b.energy > 150 &&
    Math.abs(l.s - BRIDGE.mid) < BRIDGE.radius + (b.wide ? 6 : 0) &&
    Math.abs(l.off) < reachOut &&
    b.at.y > BRIDGE.spring
  ) {
    w.shock += b.energy
    if (w.shock > 1500) {
      w.shock = 0
      const at = clamp(l.s, BRIDGE.mid - 4, BRIDGE.mid + 4)
      for (const a of w.frame.arches)
        for (const s of a.slices) {
          const p = w.frame.stones[s[0]].at
          if (Math.abs(onSpan(p.x, p.z).s - at) < 1.2)
            for (const i of s)
              if (remove(w.structure, i)) drop(w.rubble, [i], add(scale(b.dir, 4), jitter(w, 2)), jitter(w, 3))
        }
    }
  }
  if (b.wide) return
  knock(w, b.at, b.dir, r, clamp(r * 1.6, 1.5, 6), 0.8)
}

function fire(w: World, to: V3, c: Controls): void {
  const v = aimVelocity(GUN.muzzle, to)
  w.shells.push({ id: w.shots++, p: GUN.muzzle, v, age: 0, heavy: c.heavy, chase: c.chase })
  w.reload = GUN.reload
  w.events.push({ type: 'fire', at: GUN.muzzle, dir: unit(v) })
}

function grindOut(w: World): void {
  const crushed = grind(w.structure, STEP)
  for (const i of crushed) {
    const s = w.frame.stones[i]
    const out = unit(v3(s.at.x - TOWER.x, 0, s.at.z - TOWER.z))
    drop(w.rubble, [i], add(scale(out, w.dice(1.5, 4)), v3(0, w.dice(0, 1.5), 0)), jitter(w, 3))
    w.events.push({ type: 'crack', at: s.at, strength: 0.35 })
  }
}

export function step(w: World, c: Controls): SimEvent[] {
  w.events = []
  w.tick++
  w.seconds = w.tick * STEP
  w.reload = Math.max(0, w.reload - STEP)
  if (c.aim) w.aim = c.aim
  if (c.fire && c.aim && w.reload <= 0) fire(w, c.aim, c)
  w.shells = w.shells.filter((s) => {
    if (w.steer && !w.steer(s)) return false
    const l = fly(s, w.rubble.physics, (h) => solid(w, h))
    if (!l) return true
    if (l.kind === 'hit') blast(w, l.hit, l.dir, (s.heavy ? 1.5 : 1) * w.calibre)
    if (l.kind === 'sea') w.events.push({ type: 'miss', at: l.at, water: true })
    return false
  })
  grindOut(w)
  w.wait -= STEP
  if (w.structure.dirty && w.wait <= 0) {
    w.wait = 0.1
    const v = settle(w.structure)
    for (const f of v.falls) topple(w, f)
    for (const g of v.loose) release(w, g)
  }
  drive(w.rubble)
  w.rubble.physics.world.step()
  read(w.rubble)
  const blows: Blow[] = []
  afterStep({
    r: w.rubble,
    b: w.budget,
    dice: w.dice,
    events: w.events,
    blows,
    solidAt: (p, part) => solidAt(w, p, part),
  })
  for (const b of blows) struck(w, b)
  return w.events
}

function solid(w: World, handle: number): boolean {
  const ch = w.rubble.chunkOf.get(handle)
  return !ch || ch.stones.length > 14
}

export const foresee = (w: World, to: V3): Hit | null => trace(GUN.muzzle, to, w.rubble.physics, (h) => solid(w, h))

export function pick(w: World, from: V3, dir: V3): V3 {
  const hit = w.rubble.physics.cast(from, dir, 400, (h) => solid(w, h))
  if (hit && hit.at.y > 0) return hit.at
  if (dir.y < -0.01) return along(from, dir, Math.min(400, -from.y / dir.y))
  return along(from, dir, 300)
}
