import { GRAVITY, STEP, add, along, clamp, scale, sub, unit, v3 } from './math.ts'
import type { V3 } from './math.ts'
import type { Hit, Physics } from './physics.ts'
import { SEA, SHIP } from './site.ts'

export const GUN = { speed: 120, reload: 1.1, blast: 2.3, muzzle: v3(SHIP.x - 0.6, SHIP.deck + 1.1, SHIP.z - 2) }

export interface Shell {
  id: number
  p: V3
  v: V3
  age: number
  heavy?: boolean
  chase?: number
}

export function aimVelocity(from: V3, to: V3): V3 {
  const d = sub(to, from)
  const t = clamp(Math.hypot(d.x, d.y, d.z) / GUN.speed, 0.2, 3)
  return v3(d.x / t, d.y / t + 0.5 * GRAVITY * t, d.z / t)
}

type Landing = { kind: 'hit'; hit: Hit; dir: V3 } | { kind: 'sea'; at: V3 } | { kind: 'lost' } | null

export function fly(s: Shell, physics: Physics, keep: (collider: number) => boolean): Landing {
  s.age += STEP
  const next = v3(s.v.x, s.v.y - GRAVITY * STEP, s.v.z)
  const move = scale(add(s.v, next), 0.5 * STEP)
  const far = Math.hypot(move.x, move.y, move.z)
  const dir = unit(move)
  const hit = physics.cast(s.p, dir, far, keep)
  if (hit && hit.at.y > SEA) return { kind: 'hit', hit, dir }
  const to = add(s.p, move)
  if (to.y <= SEA) return { kind: 'sea', at: along(s.p, move, (s.p.y - SEA) / (s.p.y - to.y)) }
  s.p = to
  s.v = next
  return s.age > 6 ? { kind: 'lost' } : null
}

export function trace(from: V3, to: V3, physics: Physics, keep: (collider: number) => boolean): Hit | null {
  const s: Shell = { id: -1, p: from, v: aimVelocity(from, to), age: 0 }
  for (;;) {
    const l = fly(s, physics, keep)
    if (l) return l.kind === 'hit' ? l.hit : null
  }
}
