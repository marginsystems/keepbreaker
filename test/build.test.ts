import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import test from 'node:test'
import { buildCastle } from '../src/sim/castle.ts'
import { relief } from '../src/sim/site.ts'
import { buildStacks, rasterize, readScan } from '../src/world/stacks.ts'
import { stamp } from '../src/world/stamp.ts'

interface Light {
  stamp: string
  stones: number
  counts: number[]
}

const json = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T

test('the baked light matches the castle and the sun', () => {
  const stones = buildCastle().stones
  const light = json<Light>('public/world/light.json')
  const sky = json<{ sun: number[]; width: number }>('public/world/sky.json')
  assert.equal(sky.width, 4096)
  assert.equal(light.stamp, stamp(stones, sky.sun), 'run sh tools/bake/build.sh')
  assert.equal(statSync('public/world/stones.bin').size, stones.length * 24)
  const [nx, ny, nz] = light.counts
  const probes = readFileSync('public/world/probes.bin')
  const slab = nx * ny * nz * 4
  assert.equal(probes.length, slab * 12)
  const mean = (k: number): number => {
    let sum = 0
    for (let i = k * slab; i < (k + 1) * slab; i += 4) sum += probes[i + 1]
    return sum / (slab / 4)
  }
  assert.ok(mean(8) > mean(9) * 1.5, 'more light comes from above than from below')
  assert.ok(mean(2) < mean(8), 'the standing castle shades the sky')
})

test('turning one stone makes the baked light stale', () => {
  const stones = buildCastle().stones
  const sun = [0, 1, 0]
  const turned = stones.map((s, i) => (i ? s : { ...s, turn: { ...s.turn, y: s.turn.y + 0.2 } }))
  assert.notEqual(stamp(turned, sun), stamp(stones, sun))
})

test('the ground the stones land on matches the rocks that are drawn', () => {
  const file = readFileSync('public/world/scan.bin')
  const stacks = buildStacks(readScan(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)))
  const h = rasterize([stacks.walls, stacks.cores])
  const kept = relief()
  assert.equal(kept.length, h.length)
  for (let i = 0; i < h.length; i += 97) assert.ok(Math.abs(h[i] - kept[i]) < 0.01, 'run node tools/relief.ts')
})
