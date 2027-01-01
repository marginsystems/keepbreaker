import { rotate, v3 } from '../sim/math.ts'
import type { V3 } from '../sim/math.ts'
import { SPAN } from '../sim/site.ts'
import type { Stone } from '../sim/types.ts'

interface Faces {
  out: V3
  outAt: V3
  inAt: V3
}

export function facesOf(s: Stone): Faces {
  let axis = v3(0, 0, 1)
  let depth = s.half.z
  if (s.part === -1) {
    const off = (s.at.x - SPAN.from.x) * SPAN.side.x + (s.at.z - SPAN.from.z) * SPAN.side.z
    if (Math.abs(off) < 0.2) {
      axis = v3(0, 1, 0)
      depth = s.half.y
    } else {
      const z = rotate(s.turn, axis)
      if ((z.x * SPAN.side.x + z.z * SPAN.side.z) * off < 0) axis = v3(0, 0, -1)
    }
  } else if (s.stuff === 'timber' && s.half.y < 0.18) {
    axis = v3(0, 1, 0)
    depth = s.half.y
  }
  const n = rotate(s.turn, axis)
  const d = depth + 0.25
  return {
    out: axis,
    outAt: v3(s.at.x + n.x * d, s.at.y + n.y * d, s.at.z + n.z * d),
    inAt: v3(s.at.x - n.x * d, s.at.y - n.y * d, s.at.z - n.z * d),
  }
}
