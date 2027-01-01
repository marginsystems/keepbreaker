import { FIELD, ground } from '../sim/site.ts'
import type { Stone } from '../sim/types.ts'
import { GRID } from './land.ts'

export function stamp(stones: readonly Stone[], sun: readonly number[]): string {
  let h = 2166136261
  const mix = (v: number): void => {
    h = Math.imul(h ^ Math.round(v * 100), 16777619) >>> 0
  }
  for (const s of stones)
    [s.at.x, s.at.y, s.at.z, s.half.x, s.half.y, s.half.z, s.turn.x, s.turn.y, s.turn.z, s.turn.w].forEach(mix)
  for (let i = 0; i < 400; i++) mix(ground(FIELD.x0 + ((i * 37) % 100), FIELD.z0 + ((i * 61) % 100)))
  ;[...GRID.origin, ...GRID.spacing, ...GRID.counts, ...sun].forEach(mix)
  return h.toString(16)
}
