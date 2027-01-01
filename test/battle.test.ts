import assert from 'node:assert/strict'
import test from 'node:test'
import { RULES, aimAt, createBattle, fight, stars } from '../src/sim/battle.ts'
import type { Battle, BattleEvent } from '../src/sim/battle.ts'
import { GUN } from '../src/sim/cannon.ts'
import { captain } from '../src/sim/captain.ts'
import { sub, unit, v3 } from '../src/sim/math.ts'
import type { Controls } from '../src/sim/types.ts'
import { createWorld, dispose, prepare } from '../src/sim/world.ts'
import type { World } from '../src/sim/world.ts'

await prepare()

const IDLE: Controls = { aim: null, fire: false }

function run(w: World, b: Battle, seconds: number, c: (w: World, b: Battle) => Controls = () => IDLE): string[] {
  const seen: BattleEvent['type'][] = []
  for (let i = 0; i < seconds * 60; i++) {
    fight(w, b, c(w, b))
    for (const e of b.events) seen.push(e.type)
  }
  return seen
}

function open(): [World, Battle] {
  const w = createWorld(1)
  return [w, createBattle(w, 1)]
}

test('the scripted captain brings the whole castle down', () => {
  const [w, b] = open()
  const seen = run(w, b, 100, captain)
  assert.equal(b.outcome, 'won')
  assert.ok(seen.includes('powder') && seen.includes('caught'))
  assert.ok(w.shots > 6, `won with only ${w.shots} shots`)
  assert.ok(stars(b) >= 2, `score ${b.score}`)
  dispose(w)
})

test('every post can be hit from the ship', () => {
  for (let i = 0; i < 6; i++) {
    const [w, b] = open()
    const p = b.posts[i]
    const lock = aimAt(b, GUN.muzzle, unit(sub(p.at, GUN.muzzle)), 200)
    assert.equal(lock?.at, p.at)
    fight(w, b, { aim: p.at, fire: true })
    assert.equal(b.shot, RULES.shot - 1)
    run(w, b, 2)
    assert.equal(p.alive, false, `post ${i}`)
    if (p.kind === 'battery') assert.equal(b.bombs, RULES.bombs + 1)
    dispose(w)
  }
})

test('ignored fire sinks the ship', () => {
  const [w, b] = open()
  run(w, b, 120)
  assert.equal(b.outcome, 'sunk')
  assert.equal(stars(b), 0)
  dispose(w)
})

test('running out of shot ends the battle', () => {
  const [w, b] = open()
  b.shot = 1
  b.bombs = 1
  const seen = run(w, b, 12, () => ({ aim: v3(-60, 0, 60), fire: true }))
  assert.equal(w.shots, 2)
  assert.ok(seen.includes('empty'))
  assert.equal(b.outcome, 'spent')
  dispose(w)
})
