import { gunner } from '../src/sim/gunner.ts'
import type { V3 } from '../src/sim/math.ts'
import { createWorld, prepare, step } from '../src/sim/world.ts'

const [plan = 'tower', seconds = '24'] = process.argv.slice(2)
await prepare()
const w = createWorld(1)
const at = (v: V3): string => `${v.x.toFixed(1)},${v.y.toFixed(1)},${v.z.toFixed(1)}`
let spent = 0
let worst = 0
for (let i = 0; i < Number(seconds) * 60; i++) {
  const t = performance.now()
  const events = step(w, gunner(w, plan))
  const d = performance.now() - t
  spent += d
  worst = Math.max(worst, d)
  for (const e of events) {
    const head = `${w.seconds.toFixed(2)} ${e.type} ${at(e.at)}`
    if (e.type === 'blast') console.log(head, `${e.stones} stones`)
    if (e.type === 'topple')
      console.log(head, `${e.mass.toFixed(0)} t toward ${Math.atan2(e.dir.z, e.dir.x).toFixed(2)}`)
    if (e.type === 'miss') console.log(head)
  }
  if (i % 60 === 59) {
    console.log(
      `  ${w.seconds.toFixed(0)}s standing ${w.structure.standing} bodies ${w.rubble.chunks.length} step ${(spent / 60).toFixed(1)} ms worst ${worst.toFixed(0)}`,
    )
    spent = worst = 0
  }
}
