import { dice } from '../sim/random.ts'

interface BlockMesh {
  position: Float32Array
  pull: Float32Array
  normal: Float32Array
  index: Uint16Array
}

type T3 = [number, number, number]

export function blockMesh(seed: number, rough: number): BlockMesh {
  const roll = dice(seed)
  const pos: number[] = []
  const pull: number[] = []
  const nor: number[] = []
  const idx: number[] = []
  const chip: number[] = []
  for (let c = 0; c < 8; c++) chip.push(1 + (roll() < 0.45 ? roll(0.5, 3.2) * rough : roll(0, 0.6) * rough))
  const corner = (s: T3): number => (s[0] > 0 ? 1 : 0) + (s[1] > 0 ? 2 : 0) + (s[2] > 0 ? 4 : 0)
  const vert = (s: T3, axis: number, n: T3): number => {
    const k = chip[corner(s)]
    pos.push(...s)
    for (let a = 0; a < 3; a++) pull.push(a === axis ? 0 : k)
    nor.push(...n)
    return pos.length / 3 - 1
  }
  const quad = (a: number, b: number, c: number, d: number, n: T3): void => {
    const P = (i: number): T3 => [0, 1, 2].map((k) => pos[i * 3 + k] * (1 - pull[i * 3 + k] * 0.1)) as T3
    const A = P(a)
    const B = P(b)
    const C = P(c)
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]]
    const v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]]
    const f =
      (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2]
    if (f > 0) idx.push(a, b, c, ...(d >= 0 ? [a, c, d] : []))
    else idx.push(a, c, b, ...(d >= 0 ? [a, d, c] : []))
  }
  const unit = (n: T3): T3 => {
    const l = Math.hypot(...n)
    return [n[0] / l, n[1] / l, n[2] / l]
  }
  const ring: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]
  for (let a = 0; a < 3; a++)
    for (const side of [-1, 1]) {
      const n: T3 = [0, 0, 0]
      n[a] = side
      const q = ring.map(([i, j]) => {
        const s: T3 = [0, 0, 0]
        s[a] = side
        s[(a + 1) % 3] = i
        s[(a + 2) % 3] = j
        return vert(s, a, n)
      })
      quad(q[0], q[1], q[2], q[3], n)
    }
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3
    const c = (a + 2) % 3
    for (const [i, j] of ring) {
      const n: T3 = [0, 0, 0]
      n[b] = i
      n[c] = j
      const m = unit(n)
      const at = (e: number, axis: number): number => {
        const s: T3 = [0, 0, 0]
        s[a] = e
        s[b] = i
        s[c] = j
        return vert(s, axis, m)
      }
      quad(at(-1, b), at(1, b), at(1, c), at(-1, c), m)
    }
  }
  for (let k = 0; k < 8; k++) {
    const s: T3 = [k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1]
    const m = unit(s)
    quad(vert(s, 0, m), vert(s, 1, m), vert(s, 2, m), -1, m)
  }
  return {
    position: new Float32Array(pos),
    pull: new Float32Array(pull),
    normal: new Float32Array(nor),
    index: new Uint16Array(idx),
  }
}
