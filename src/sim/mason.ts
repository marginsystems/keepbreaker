import { axisAngle, fromAxes, multiply, turn, v3 } from './math.ts'
import type { Quat, V3 } from './math.ts'
import type { Dice } from './random.ts'
import type { Arch, Stone, Stuff } from './types.ts'

const DENSITY: Record<Stuff, number> = { stone: 2.2, trim: 2.3, dark: 2.4, timber: 0.6, slate: 0.9, iron: 7 }

export interface Mason {
  stones: Stone[]
  arches: Arch[]
  dice: Dice
  part: number
  put(at: V3, half: V3, rot: Quat, stuff?: Stuff, taper?: number, wedge?: number): Stone
  id(s: Stone): number
}

export function createMason(dice: Dice): Mason {
  const ids = new Map<Stone, number>()
  const m: Mason = {
    stones: [],
    arches: [],
    dice,
    part: 0,
    put(at, half, rot, stuff = 'stone', taper = 1, wedge = 1) {
      const volume = 8 * half.x * half.y * half.z * ((1 + taper) / 2) * ((1 + wedge) / 2)
      const s: Stone = {
        at,
        half,
        turn: rot,
        stuff,
        taper,
        wedge,
        mass: volume * DENSITY[stuff],
        anchored: false,
        part: m.part,
        cell: 0,
        grain: dice(),
      }
      ids.set(s, m.stones.length)
      m.stones.push(s)
      return s
    },
    id: (s) => ids.get(s) ?? -1,
  }
  return m
}

export const facing = (angle: number): Quat => turn(Math.PI / 2 - angle)

export const tiltOut = (angle: number, lean: number): Quat => multiply(facing(angle), axisAngle(v3(1, 0, 0), lean))

interface Ring {
  x: number
  z: number
  y: number
  outer: number
  thick: number
  high: number
  long: number
  shift: number
  stuff?: Stuff
  open?: (angle: number, y: number) => boolean
  gaps?: [number, number][]
}

function lengths(m: Mason, total: number, long: number, shift: number): number[] {
  const out: number[] = []
  let s = 0
  let first = true
  while (s < total - 0.05) {
    let w = long * (first && shift ? shift : m.dice(0.7, 1.3))
    first = false
    if (total - s - w < long * 0.45) w = total - s
    out.push(w)
    s += w
  }
  return out
}

function wedgeOf(m: Mason, r: Ring, a: number, da: number): Stone {
  const mid = r.outer - r.thick / 2
  const c = a + da / 2
  const half = v3(Math.tan(da / 2) * r.outer, r.high / 2, r.thick / 2)
  const at = v3(r.x + Math.cos(c) * mid, r.y + r.high / 2, r.z + Math.sin(c) * mid)
  return m.put(at, half, facing(c), r.stuff, (r.outer - r.thick) / r.outer)
}

export function ring(m: Mason, r: Ring): Stone[] {
  const mid = r.outer - r.thick / 2
  const out: Stone[] = []
  const full = Math.PI * 2
  const arcs: [number, number][] = []
  const gaps = (r.gaps ?? [])
    .map(([c, w]): [number, number] => [(((c - w / 2) % full) + full) % full, w])
    .sort((p, q) => p[0] - q[0])
  if (!gaps.length) arcs.push([(r.shift * r.long) / mid, full])
  gaps.forEach(([c, w], i) => {
    const next = i + 1 < gaps.length ? gaps[i + 1][0] : gaps[0][0] + full
    if (next - (c + w) > 0.02) arcs.push([c + w, next - (c + w)])
  })
  for (const [start, span] of arcs) {
    const total = span * mid
    const parts = lengths(m, total, r.long, r.shift)
    const sum = parts.reduce((t, w) => t + w, 0)
    let a = start
    for (const w of parts) {
      const da = (w / sum) * span
      if (!r.open?.(a + da / 2, r.y + r.high / 2)) out.push(wedgeOf(m, r, a, da))
      a += da
    }
  }
  return out
}

interface Line {
  from: V3
  dir: V3
  side: V3
  len: number
  rot: Quat
  at(s: number, y: number, off?: number): V3
}

export function line(from: V3, to: V3): Line {
  const len = Math.hypot(to.x - from.x, to.z - from.z)
  const dir = v3((to.x - from.x) / len, 0, (to.z - from.z) / len)
  const side = v3(-dir.z, 0, dir.x)
  return {
    from,
    dir,
    side,
    len,
    rot: turn(Math.atan2(-dir.z, dir.x)),
    at: (s, y, off = 0) => v3(from.x + dir.x * s + side.x * off, y, from.z + dir.z * s + side.z * off),
  }
}

interface Run {
  on: Line
  a: number
  b: number
  y: number
  off?: number
  thick: number
  high: number
  long: number
  shift: number
  stuff?: Stuff
  open?: (along: number, y: number) => boolean
}

export function run(m: Mason, r: Run): Stone[] {
  const out: Stone[] = []
  let s = r.a
  for (const w of lengths(m, r.b - r.a, r.long, r.shift)) {
    const c = s + w / 2
    if (!r.open?.(c, r.y + r.high / 2))
      out.push(m.put(r.on.at(c, r.y + r.high / 2, r.off), v3(w / 2, r.high / 2, r.thick / 2), r.on.rot, r.stuff))
    s += w
  }
  return out
}

interface Vault {
  on: Line
  mid: number
  spring: number
  radius: number
  deep: number
  thick: number
  rows: number
}

export function vault(m: Mason, v: Vault): Arch {
  const outer = v.radius + v.deep
  const n = Math.round((Math.PI * (v.radius + v.deep / 2)) / 0.95) | 1
  const arch: Arch = { ring: [], slices: [], left: [], right: [], load: [] }
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) * Math.PI
    const c = Math.cos(t)
    const s = Math.sin(t)
    const out = v3(v.on.dir.x * c, s, v.on.dir.z * c)
    const inward = v3(-out.x, -out.y, -out.z)
    const along = v3(v.on.dir.x * -s, c, v.on.dir.z * -s)
    const rot = fromAxes(along, inward, v.on.side)
    const r = v.radius + v.deep / 2
    const cuts = i % 2 ? [0, 0.5, 1] : [0, 0.3, 0.7, 1]
    const split = v.rows > 1 ? cuts : [0, 1]
    const slice: number[] = []
    arch.slices.push(slice)
    for (let k = 0; k + 1 < split.length; k++) {
      const o0 = (split[k] - 0.5) * v.thick
      const o1 = (split[k + 1] - 0.5) * v.thick
      const key = i === (n - 1) / 2 ? 0.15 : 0
      const half = v3(Math.tan(Math.PI / n / 2) * outer, v.deep / 2 + key, (o1 - o0) / 2 + key * 0.5)
      const stone = m.put(
        v.on.at(v.mid + c * r, v.spring + s * r, (o0 + o1) / 2),
        half,
        rot,
        'trim',
        1,
        v.radius / outer,
      )
      const id = m.id(stone)
      arch.ring.push(id)
      slice.push(id)
      if (i === n - 1) arch.left.push(id)
      if (i === 0) arch.right.push(id)
    }
  }
  m.arches.push(arch)
  return arch
}
