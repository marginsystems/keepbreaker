import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { buildCastle } from '../../src/sim/castle.ts'
import { add, rotate, v3 } from '../../src/sim/math.ts'
import { SEA } from '../../src/sim/site.ts'
import { facesOf } from '../../src/world/faces.ts'
import { GRID } from '../../src/world/land.ts'
import type { Sheet } from '../../src/world/sheet.ts'
import { buildStacks, readScan } from '../../src/world/stacks.ts'
import { stamp } from '../../src/world/stamp.ts'

const dir = 'tools/bake/cache'
mkdirSync(dir, { recursive: true })
const sky = JSON.parse(readFileSync('public/world/sky.json', 'utf8')) as { sun: number[] }
const file = readFileSync('public/world/scan.bin')
const stacks = buildStacks(readScan(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)))
const stones = buildCastle().stones

const chunks: Buffer[] = []
let size = 0
const put = (a: Float32Array | Uint32Array): number => {
  const at = size
  const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength)
  chunks.push(b)
  size += b.length
  return at
}
const part = (s: Sheet): Record<string, number> => ({
  count: s.position.length / 3,
  triangles: s.index.length / 3,
  position: put(s.position),
  normal: put(s.normal),
  uv: put(s.uv),
  index: put(s.index),
})

const boxes = new Float32Array(stones.length * 24)
const samples = new Float32Array(stones.length * 12)
stones.forEach((s, i) => {
  for (let c = 0; c < 8; c++) {
    const x = c & 1 ? 1 : -1
    const y = c & 2 ? 1 : -1
    const z = c & 4 ? 1 : -1
    const k = (z > 0 ? 1 : s.taper) * (y > 0 ? s.wedge : 1)
    const p = add(s.at, rotate(s.turn, v3(x * s.half.x * k, y * s.half.y, z * s.half.z)))
    boxes.set([p.x, p.y, p.z], i * 24 + c * 3)
  }
  const f = facesOf(s)
  const n = rotate(s.turn, f.out)
  samples.set([f.outAt.x, f.outAt.y, f.outAt.z, n.x, n.y, n.z, f.inAt.x, f.inAt.y, f.inAt.z, -n.x, -n.y, -n.z], i * 12)
})

const head = {
  atlas: 1024,
  stamp: stamp(stones, sky.sun),
  sea: SEA,
  grid: GRID,
  cores: part(stacks.cores),
  walls: part(stacks.walls),
  stones: stones.length,
  boxes: put(boxes),
  samples: put(samples),
}
writeFileSync(`${dir}/world.bin`, Buffer.concat(chunks))
writeFileSync(`${dir}/world.json`, JSON.stringify(head))
console.log('stamp', head.stamp, stones.length, 'stones')
