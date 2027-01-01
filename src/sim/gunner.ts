import { GUN } from './cannon.ts'
import { distance, v3, wrap } from './math.ts'
import type { V3 } from './math.ts'
import { BRIDGE, GATE, SPAN, TOWER } from './site.ts'
import type { Controls } from './types.ts'
import { foresee } from './world.ts'
import type { World } from './world.ts'

interface Shot {
  at: number
  part: number
  angle: number
  h: number
  until?: number
  to?: V3
}

const series = (start: number, n: number, part: number, angle: number, h: number, until: number): Shot[] =>
  Array.from({ length: n }, (_, i) => ({
    at: start + i * 1.3,
    part,
    angle: angle + [0, 0.4, -0.4, 0.7, -0.6, 0.2, -0.2][i % 7],
    h,
    until,
  }))

export const crown = (ds: number): V3 =>
  SPAN.at(BRIDGE.mid + ds, BRIDGE.spring + Math.sqrt(BRIDGE.radius ** 2 - ds * ds) + 0.6, 1.7)

const OPENER: Shot = { at: 0.8, part: 0, angle: 1.1, h: 15 }

const PLANS: Record<string, Shot[]> = {
  tower: [OPENER, ...series(2.4, 7, 0, 0.2, 4, 1)],
  bridge: [0, 1].map((i) => ({ at: 1 + i * 1.5, part: -1, angle: 0, h: 0, to: crown([0.5, -2, 2.5, -0.5][i]) })),
  gate: series(1, 6, 1, 2.2, 4, 1),
  left: series(1, 8, 0, 2.1, 4, 1),
  high: series(1, 8, 0, 1.3, 12, 1),
}

export function target(w: World, s: Pick<Shot, 'part' | 'angle' | 'h' | 'to'>): V3 | null {
  if (s.to) return s.to
  const c = s.part === 0 ? v3(TOWER.x, TOWER.base, TOWER.z) : v3(GATE.at.x, GATE.base, GATE.at.z)
  const found: { at: V3; k: number }[] = []
  const S = w.frame.stones
  for (let i = 0; i < S.length; i++) {
    const st = S[i]
    if (st.part !== s.part || !w.structure.alive[i] || st.anchored || st.stuff === 'timber') continue
    const dh = Math.abs(st.at.y - c.y - s.h)
    if (dh > 2.5) continue
    const a = Math.atan2(st.at.z - c.z, st.at.x - c.x)
    const view = Math.atan2(GUN.muzzle.z - c.z, GUN.muzzle.x - c.x)
    if (Math.abs(wrap(a - view)) > 1.25) continue
    found.push({ at: st.at, k: Math.abs(wrap(a - s.angle)) * 4 + dh })
  }
  found.sort((p, q) => p.k - q.k)
  for (let n = 0; n < Math.min(found.length, 200); n += 4) {
    const hit = foresee(w, found[n].at)
    if (hit && distance(hit.at, found[n].at) < 1.5 && Math.hypot(hit.at.x - c.x, hit.at.z - c.z) > 3) return found[n].at
  }
  return null
}

const chosen = new WeakMap<World, { i: number; to: V3 | null; sure: boolean }>()

export function gunner(w: World, plan = 'tower'): Controls {
  const shots = PLANS[plan] ?? PLANS.tower
  let i = shots.findIndex((s) => w.seconds < s.at + 0.4)
  if (i < 0) i = shots.length - 1
  const s = shots[i]
  const at = s.at
  let memo = chosen.get(w)
  const due = w.seconds >= at
  if (!memo || memo.i !== i || (due && !memo.sure)) {
    memo = { i, to: target(w, s), sure: due }
    chosen.set(w, memo)
  }
  const failing = w.structure.stressed.length > 6
  const done = (s.until !== undefined && (w.falls >= s.until || failing)) || !memo.to
  if (done) return { aim: w.aim, fire: false }
  const to = memo.to ?? w.aim
  return { aim: to, fire: w.seconds >= at && w.seconds < at + 0.3 }
}
