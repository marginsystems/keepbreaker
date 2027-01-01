import { RULES } from './battle.ts'
import type { Battle } from './battle.ts'
import { crown, target } from './gunner.ts'
import type { V3 } from './math.ts'
import type { Controls } from './types.ts'
import type { World } from './world.ts'

const SWAY = [0, 0.3, -0.3, 0.5, -0.5]

function choose(w: World, b: Battle): V3 {
  const [keep, bridge] = b.goals
  const open = b.posts.find((p) => p.alive && p.fuse < 0 && p.kind === 'powder')
  if (open) return open.at
  const gun = b.posts.find((p) => p.alive && p.fuse < 0)
  if (gun) return gun.at
  const k = SWAY[w.shots % SWAY.length]
  const h = 4 + (Math.floor(w.shots / 8) % 3) * 3
  if (!keep.done) return target(w, { part: 0, angle: 0.5 + k, h }) ?? keep.at
  if (!bridge.done) return crown(k * 5)
  return target(w, { part: 1, angle: 2 + k, h }) ?? b.goals[2].at
}

export function captain(w: World, b: Battle, dodge = true): Controls {
  if (w.reload > 0 || b.outcome !== 'fighting') return { aim: w.aim, fire: false }
  const f = dodge ? b.balls.find((x) => !x.chased && x.age > RULES.flight * 0.3) : undefined
  if (f) return { aim: f.p, fire: true, chase: f.id }
  if (w.tick % 150 !== 50 || w.structure.stressed.length > 6) return { aim: w.aim, fire: false }
  return { aim: choose(w, b), fire: true, heavy: w.shots % 5 === 4 }
}
