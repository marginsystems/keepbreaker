import assert from 'node:assert/strict'
import test from 'node:test'
import { findBonds } from '../src/sim/bond.ts'
import { createFrame } from '../src/sim/frame.ts'
import type { Frame } from '../src/sim/frame.ts'
import { findLoads } from '../src/sim/load.ts'
import { createMason, ring } from '../src/sim/mason.ts'
import { wrap } from '../src/sim/math.ts'
import { dice } from '../src/sim/random.ts'
import { hull } from '../src/sim/section.ts'
import { createStructure, grind, remove, settle } from '../src/sim/structure.ts'
import { findSupport } from '../src/sim/support.ts'

function column(): Frame {
  const m = createMason(dice(3))
  for (let c = 0; c < 30; c++) {
    const list = ring(m, { x: 0, z: 0, y: c * 0.6, outer: 4, thick: 1, high: 0.6, long: 1.2, shift: (c % 2) * 0.5 })
    if (c === 0) for (const s of list) s.anchored = true
  }
  return createFrame({ stones: m.stones, bonds: findBonds(m.stones), arches: [] })
}

const frame = column()

test('every stone of a whole column is carried and all weight reaches the ground', () => {
  const sup = findSupport(frame, new Uint8Array(frame.stones.length).fill(1))
  assert.equal(sup.order.length, frame.stones.length)
  const L = findLoads(frame, sup)
  let total = 0
  let ground = 0
  frame.stones.forEach((s, i) => {
    total += s.mass
    if (s.anchored) ground += L.load[i]
  })
  assert.ok(Math.abs(total - ground) < 1e-6 * total)
})

test('a small hole holds, a wide one brings the column down that way', () => {
  const cutAway = (width: number): ReturnType<typeof settle> => {
    const s = createStructure(frame, 0.6)
    frame.stones.forEach((st, i) => {
      if (st.at.y > 2 && st.at.y < 4 && Math.abs(wrap(Math.atan2(st.at.z, st.at.x))) < width) remove(s, i)
    })
    let v = settle(s)
    for (let k = 0; k < 100 && !v.falls.length; k++) {
      grind(s, 0.1)
      v = settle(s)
    }
    return v
  }
  assert.equal(cutAway(0.25).falls.length, 0)
  const v = cutAway(1.7)
  assert.equal(v.falls.length, 1)
  assert.ok(v.falls[0].dir.x > 0.9)
})

test('the hull keeps only outer corners', () => {
  const h = hull([
    { x: 0, z: 0 },
    { x: 2, z: 0 },
    { x: 1, z: 1 },
    { x: 2, z: 2 },
    { x: 0, z: 2 },
  ])
  assert.equal(h.length, 4)
})
