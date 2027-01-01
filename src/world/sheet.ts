import type { V3 } from '../sim/math.ts'

export interface Sheet {
  position: Float32Array
  normal: Float32Array
  uv: Float32Array
  index: Uint32Array
}

export function sheet(cols: number, rows: number, at: (i: number, j: number) => V3, wrap = false): Sheet {
  const count = (cols + 1) * (rows + 1)
  const position = new Float32Array(count * 3)
  const normal = new Float32Array(count * 3)
  const uv = new Float32Array(count * 2)
  const index = new Uint32Array(cols * rows * 6)
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const k = j * (cols + 1) + i
      const p = at(i, j)
      position.set([p.x, p.y, p.z], k * 3)
      uv.set([i / cols, j / rows], k * 2)
    }
  let t = 0
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i
      const b = a + cols + 1
      index.set([a, b, a + 1, a + 1, b, b + 1], t)
      t += 6
    }
  for (let f = 0; f < index.length; f += 3) {
    const [a, b, c] = [index[f] * 3, index[f + 1] * 3, index[f + 2] * 3]
    const ux = position[b] - position[a]
    const uy = position[b + 1] - position[a + 1]
    const uz = position[b + 2] - position[a + 2]
    const vx = position[c] - position[a]
    const vy = position[c + 1] - position[a + 1]
    const vz = position[c + 2] - position[a + 2]
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    for (const o of [a, b, c]) for (let k = 0; k < 3; k++) normal[o + k] += n[k]
  }
  if (wrap)
    for (let j = 0; j <= rows; j++) {
      const a = j * (cols + 1) * 3
      const b = a + cols * 3
      for (let k = 0; k < 3; k++) normal[a + k] = normal[b + k] = normal[a + k] + normal[b + k]
    }
  for (let o = 0; o < normal.length; o += 3) {
    const l = Math.hypot(normal[o], normal[o + 1], normal[o + 2]) || 1
    for (let k = 0; k < 3; k++) normal[o + k] /= l
  }
  return { position, normal, uv, index }
}

export function merge(parts: Sheet[], tile: boolean): Sheet {
  const nv = parts.reduce((n, p) => n + p.position.length / 3, 0)
  const ni = parts.reduce((n, p) => n + p.index.length, 0)
  const out: Sheet = {
    position: new Float32Array(nv * 3),
    normal: new Float32Array(nv * 3),
    uv: new Float32Array(nv * 2),
    index: new Uint32Array(ni),
  }
  const tiles = Math.ceil(Math.sqrt(parts.length))
  let v = 0
  let f = 0
  parts.forEach((p, n) => {
    out.position.set(p.position, v * 3)
    out.normal.set(p.normal, v * 3)
    const tx = n % tiles
    const ty = Math.floor(n / tiles)
    if (!tile) out.uv.set(p.uv, v * 2)
    else
      for (let i = 0; i < p.uv.length; i += 2) {
        out.uv[v * 2 + i] = (tx + 0.01 + p.uv[i] * 0.98) / tiles
        out.uv[v * 2 + i + 1] = (ty + 0.01 + p.uv[i + 1] * 0.98) / tiles
      }
    for (let i = 0; i < p.index.length; i++) out.index[f + i] = p.index[i] + v
    v += p.position.length / 3
    f += p.index.length
  })
  return out
}
