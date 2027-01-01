import assert from 'node:assert/strict'
import test from 'node:test'
import { gunner } from '../src/sim/gunner.ts'
import type { V3 } from '../src/sim/math.ts'
import { createWorld, dispose, prepare, step } from '../src/sim/world.ts'
import type { World } from '../src/sim/world.ts'

await prepare()

interface Run {
  world: World
  falls: V3[]
  blasts: number
}

function play(plan: string, seconds: number, stopAtFall = false): Run {
  const world = createWorld(1)
  const run: Run = { world, falls: [], blasts: 0 }
  for (let i = 0; i < seconds * 60; i++) {
    for (const e of step(world, gunner(world, plan))) {
      if (e.type === 'topple') run.falls.push(e.dir)
      if (e.type === 'blast') run.blasts++
    }
    if (stopAtFall && run.falls.length) break
  }
  return run
}

test('the same seed and the same shots give the same run', () => {
  const a = play('bridge', 4).world
  const b = play('bridge', 4).world
  assert.ok(a.rubble.chunks.length > 10)
  assert.deepEqual(a.rubble.pose, b.rubble.pose)
  assert.equal(a.structure.standing, b.structure.standing)
  dispose(a)
  dispose(b)
})

test('an untouched castle stands', () => {
  const w = createWorld(1)
  for (let i = 0; i < 120; i++) assert.deepEqual(step(w, { aim: null, fire: false }), [])
  assert.equal(w.structure.standing, w.frame.stones.length)
  assert.equal(w.structure.stressed.length, 0)
  dispose(w)
})

test('the tower falls toward the side that was shot away', () => {
  const right = play('tower', 14, true)
  const left = play('left', 14, true)
  assert.equal(right.falls.length, 1)
  assert.equal(left.falls.length, 1)
  assert.ok(right.falls[0].x > 0.6, `fell toward x ${right.falls[0].x}`)
  assert.ok(left.falls[0].x < 0.3 && left.falls[0].z > 0.3, `fell toward ${JSON.stringify(left.falls[0])}`)
  dispose(right.world)
  dispose(left.world)
})

test('breaking the arch drops the span', () => {
  const run = play('bridge', 8)
  assert.ok(run.blasts >= 1)
  assert.equal(run.falls[0]?.y, -1)
  const w = run.world
  const lost = w.frame.stones.filter((s, i) => s.part === -1 && !w.structure.alive[i]).length
  assert.ok(lost > 80, `${lost} stones fell`)
  dispose(w)
})

test('the gun needs time to reload', () => {
  const w = createWorld(2)
  const aim = { x: 0, y: 20, z: 5 }
  for (let i = 0; i < 30; i++) step(w, { aim, fire: true })
  assert.equal(w.shots, 1)
  dispose(w)
})
