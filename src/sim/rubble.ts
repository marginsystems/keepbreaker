import type { Collider, RigidBody } from '@dimforge/rapier3d-compat'
import { groups } from './frame.ts'
import type { Frame } from './frame.ts'
import {
  GRAVITY,
  STEP,
  add,
  along,
  axisAngle,
  cross,
  identity,
  length,
  multiply,
  rotate,
  scale,
  sub,
  v3,
} from './math.ts'
import type { Quat, V3 } from './math.ts'
import { box, free, lump, spawn } from './physics.ts'
import type { Physics } from './physics.ts'

export interface Hinge {
  pivot: V3
  axis: V3
  angle: number
  spin: number
  arm: number
  lead: number
  release: number
  probes: number[]
  burst: boolean
}

export interface Chunk {
  id: number
  body: RigidBody
  stones: number[]
  origin: V3
  mass: number
  radius: number
  colliders: Collider[]
  owner: Map<number, number[]>
  age: number
  calm: number
  v: V3
  w: V3
  p: V3
  q: Quat
  hinge: Hinge | null
  wet: boolean
  still: number
  gone: boolean
  breaks: number
  born: number
}

export interface Rubble {
  physics: Physics
  frame: Frame
  chunks: Chunk[]
  fixed: (Collider | null)[]
  of: Map<number, number>
  chunkOf: Map<number, Chunk>
  pose: Float32Array
  before: Float32Array
  moved: Uint8Array
  count: number
}

const LUMPY = 14

export function createRubble(physics: Physics, frame: Frame): Rubble {
  const n = frame.stones.length
  const r: Rubble = {
    physics,
    frame,
    chunks: [],
    fixed: [],
    of: new Map(),
    chunkOf: new Map(),
    pose: new Float32Array(n * 7),
    before: new Float32Array(n * 7),
    moved: new Uint8Array(n),
    count: 0,
  }
  frame.stones.forEach((s, i) => {
    const c = physics.world.createCollider(box(s, s.at, s.turn, 0))
    r.fixed.push(c)
    r.of.set(c.handle, i)
    write(r.pose, i, s.at, s.turn)
  })
  r.before.set(r.pose)
  return r
}

function write(a: Float32Array, i: number, p: V3, q: Quat): void {
  const k = i * 7
  a[k] = p.x
  a[k + 1] = p.y
  a[k + 2] = p.z
  a[k + 3] = q.x
  a[k + 4] = q.y
  a[k + 5] = q.z
  a[k + 6] = q.w
}

export const posOf = (r: Rubble, i: number): V3 => v3(r.pose[i * 7], r.pose[i * 7 + 1], r.pose[i * 7 + 2])

function unfix(r: Rubble, i: number): void {
  const c = r.fixed[i]
  if (!c) return
  r.of.delete(c.handle)
  r.physics.world.removeCollider(c, true)
  r.fixed[i] = null
}

export function centroid(f: Frame, ids: number[]): { c: V3; mass: number } {
  let mass = 0
  let c = v3()
  for (const i of ids) {
    const s = f.stones[i]
    mass += s.mass
    c = along(c, s.at, s.mass)
  }
  return { c: scale(c, 1 / mass), mass }
}

export function byCell(f: Frame, ids: number[]): number[][] {
  return groups(f, ids, (a, b) => f.stones[a].cell === f.stones[b].cell)
}

function attach(r: Rubble, ch: Chunk, ids: number[], lumpy: boolean): void {
  const S = r.frame.stones
  const desc = lumpy && ids.length > 1 ? lump(S, ids, ch.origin, 0.06) : null
  if (desc) {
    const c = r.physics.world.createCollider(desc, ch.body)
    ch.colliders.push(c)
    ch.owner.set(c.handle, ids)
    r.chunkOf.set(c.handle, ch)
    return
  }
  for (const i of ids) {
    const s = S[i]
    const c = r.physics.world.createCollider(box(s, sub(s.at, ch.origin), s.turn, 0.04), ch.body)
    ch.colliders.push(c)
    ch.owner.set(c.handle, [i])
    r.chunkOf.set(c.handle, ch)
  }
}

interface Motion {
  p: V3
  q: Quat
  v: V3
  w: V3
}

function launch(r: Rubble, ids: number[], m: Motion, origin: V3, hinge: Hinge | null = null): Chunk {
  const { mass } = centroid(r.frame, ids)
  let radius = 0
  for (const i of ids) radius = Math.max(radius, length(sub(r.frame.stones[i].at, origin)))
  const body = spawn(r.physics, m.p, m.q, m.v, m.w, hinge !== null)
  const ch: Chunk = {
    id: r.count++,
    body,
    stones: ids,
    origin,
    mass,
    radius,
    colliders: [],
    owner: new Map(),
    age: 0,
    calm: 0.15,
    v: m.v,
    w: m.w,
    p: m.p,
    q: m.q,
    hinge,
    wet: false,
    still: 0,
    gone: false,
    breaks: 0,
    born: 0,
  }
  if (ids.length > LUMPY) for (const g of byCell(r.frame, ids)) attach(r, ch, g, true)
  else attach(r, ch, ids, false)
  for (const i of ids) r.moved[i] = ids.length > 40 ? 1 : 2
  r.chunks.push(ch)
  return ch
}

export function drop(r: Rubble, ids: number[], v: V3, w: V3, hinge: Hinge | null = null): Chunk {
  for (const i of ids) unfix(r, i)
  const { c } = centroid(r.frame, ids)
  return launch(r, ids, { p: c, q: identity(), v, w }, c, hinge)
}

export const toWorld = (ch: Chunk, rest: V3): V3 => add(ch.p, rotate(ch.q, sub(rest, ch.origin)))

export function discard(r: Rubble, ch: Chunk): void {
  if (ch.gone) return
  ch.gone = true
  for (const c of ch.colliders) r.chunkOf.delete(c.handle)
  r.physics.world.removeRigidBody(ch.body)
}

export function split(
  r: Rubble,
  ch: Chunk,
  parts: number[][],
  kick?: (c: V3, mass: number) => V3,
  hold?: (ids: number[]) => Hinge | null,
): Chunk[] {
  discard(r, ch)
  const out: Chunk[] = []
  for (const ids of parts) {
    if (!ids.length) continue
    const { c, mass } = centroid(r.frame, ids)
    const p = toWorld(ch, c)
    let v = add(ch.v, cross(ch.w, sub(p, ch.p)))
    if (kick) v = add(v, kick(p, mass))
    const n = launch(r, ids, { p, q: ch.q, v, w: ch.w }, c, hold?.(ids) ?? null)
    n.wet = ch.wet
    n.breaks = ch.breaks + 1
    n.born = ch.born + ch.age
    if (n.wet) soak(n)
    out.push(n)
  }
  return out
}

export function soak(ch: Chunk): void {
  ch.wet = true
  ch.body.setLinearDamping(2.2)
  ch.body.setAngularDamping(1.5)
  ch.body.setGravityScale(0.35, true)
}

export function makeHinge(f: Frame, ids: number[], pivot: V3, dir: V3, over: number, release: number): Hinge {
  const { c } = centroid(f, ids)
  const arm = Math.max(2, c.y - pivot.y)
  return {
    pivot,
    axis: v3(dir.z, 0, -dir.x),
    angle: 0,
    spin: 0.01,
    arm,
    lead: Math.atan2(Math.max(arm * 0.13, Math.min(over, arm * 0.2)), arm),
    release,
    burst: false,
    probes: ids.filter((_, k) => k % Math.max(1, Math.floor(ids.length / 160)) === 0),
  }
}

function swing(ch: Chunk, h: Hinge): void {
  const accel = (GRAVITY / (h.arm * 1.25)) * Math.sin(h.angle + h.lead)
  h.spin += accel * STEP
  h.angle += h.spin * STEP
  const q = axisAngle(h.axis, h.angle)
  const p = add(h.pivot, rotate(q, sub(ch.origin, h.pivot)))
  ch.w = scale(h.axis, h.spin)
  ch.v = cross(ch.w, sub(p, h.pivot))
  ch.body.setNextKinematicTranslation(p)
  ch.body.setNextKinematicRotation(q)
}

export function letGo(ch: Chunk): void {
  if (!ch.hinge) return
  ch.hinge = null
  ch.calm = 0.1
  free(ch.body, ch.v, ch.w)
}

export function drive(r: Rubble): void {
  r.before.set(r.pose)
  for (const ch of r.chunks) {
    if (ch.gone) continue
    if (ch.hinge) swing(ch, ch.hinge)
    else if (!ch.body.isSleeping()) {
      const v = ch.body.linvel()
      const w = ch.body.angvel()
      ch.v = v3(v.x, v.y - GRAVITY * STEP * ch.body.gravityScale(), v.z)
      ch.w = v3(w.x, w.y, w.z)
    }
  }
}

export function read(r: Rubble): void {
  r.chunks = r.chunks.filter((c) => !c.gone)
  const S = r.frame.stones
  for (const ch of r.chunks) {
    ch.age += STEP
    ch.calm -= STEP
    if (ch.body.isSleeping() && ch.age > 0.5) continue
    const t = ch.body.translation()
    const q = ch.body.rotation()
    ch.p = v3(t.x, t.y, t.z)
    ch.q = { x: q.x, y: q.y, z: q.z, w: q.w }
    for (const i of ch.stones) {
      const s = S[i]
      write(r.pose, i, toWorld(ch, s.at), multiply(ch.q, s.turn))
    }
  }
}

export function peel(r: Rubble, ch: Chunk, pick: number): number[] {
  const c = ch.colliders[pick % ch.colliders.length]
  const ids = ch.owner.get(c.handle) ?? []
  r.chunkOf.delete(c.handle)
  ch.owner.delete(c.handle)
  ch.colliders = ch.colliders.filter((o) => o !== c)
  r.physics.world.removeCollider(c, true)
  const gone = new Set(ids)
  ch.stones = ch.stones.filter((i) => !gone.has(i))
  ch.mass -= centroid(r.frame, ids).mass
  return ids
}

export function carry(r: Rubble, ch: Chunk, ids: number[], kick: V3): Chunk {
  const { c } = centroid(r.frame, ids)
  const p = toWorld(ch, c)
  const v = add(add(ch.v, cross(ch.w, sub(p, ch.p))), kick)
  const n = launch(r, ids, { p, q: ch.q, v, w: ch.w }, c)
  n.breaks = ch.breaks + 1
  n.born = ch.born + ch.age
  return n
}

export function freeze(ch: Chunk): void {
  ch.body.sleep()
  ch.v = v3()
  ch.w = v3()
}
