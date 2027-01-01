import assert from 'node:assert/strict'
import test from 'node:test'
import { createHands } from '../src/input.ts'

test('one pull fires once', () => {
  const h = createHands()
  h.trigger()
  assert.equal(h.take(), true)
  assert.equal(h.take(), false)
  h.press('Space')
  assert.equal(h.take(), true)
})

test('opposite keys cancel and losing focus lets go', () => {
  const h = createHands()
  h.press('KeyD')
  h.press('KeyW')
  assert.deepEqual([h.turn, h.zoom], [1, 1])
  h.press('ArrowLeft')
  assert.equal(h.turn, 0)
  h.clear()
  assert.deepEqual([h.turn, h.zoom], [0, 0])
  assert.equal(h.press('F5'), false)
})

test('E and the right button load a bomb', () => {
  const h = createHands()
  assert.equal(h.press('KeyE'), true)
  assert.deepEqual([h.take(), h.heavy], [true, true])
  h.trigger()
  assert.deepEqual([h.take(), h.heavy], [true, false])
})
