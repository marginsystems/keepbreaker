import { clamp, lerp, smooth, v3 } from '../sim/math.ts'
import type { V3 } from '../sim/math.ts'
import { fbm } from '../sim/noise.ts'
import { dice } from '../sim/random.ts'
import { BRIDGE, GATE, ROCKS, SEA, SPAN, TOWER, ground, onSpan, outline } from '../sim/site.ts'
import { sheet } from './sheet.ts'
import type { Sheet } from './sheet.ts'

export type Triple = [number, number, number]

export interface Grid {
  origin: Triple
  spacing: Triple
  counts: Triple
}

export const GRID: Grid = { origin: [-22, 0.8, -22], spacing: [2.5, 2.5, 2.5], counts: [34, 24, 24] }

function coast(x: number): number {
  return -520 + smooth((x - 100) / 600) * 260 + (fbm(x * 0.01, 1.7) - 0.5) * 80
}

function farHeight(x: number, z: number): number {
  const d = coast(x) - z
  const grow = 0.3 + smooth((x + 60) / 700) * 1.1 + smooth((-x - 350) / 500) * 0.6
  const top = (20 + (fbm(x * 0.008, 3.1) - 0.35) * 60) * grow
  const jag = (fbm(x * 0.03, z * 0.03) - 0.5) * 50
  const rise = smooth((d + jag) / 40)
  const ridge = 1 - Math.abs(fbm(x * 0.02, z * 0.02) * 2 - 1)
  const rough = (ridge - 0.6) * 24 * Math.sin(Math.PI * clamp(rise))
  const peaks = 1 - Math.abs(fbm(x * 0.004 + 9, z * 0.004, 5) * 2 - 1)
  const inland = peaks * peaks * 170 * smooth((d - 30) / 400) * grow
  return lerp(SEA - 12, top, rise) + rough + inland * rise
}

export function farLand(): Sheet {
  const cols = 260
  const rows = 80
  return sheet(cols, rows, (i, j) => {
    const x = lerp(1400, -1400, i / cols)
    const t = j / rows
    const z = coast(x) + 50 - (t * t * 700 + t * 100)
    return v3(x, farHeight(x, z), z)
  })
}

interface Stack {
  x: number
  z: number
  r: number
  top: number
}

export const STACKS: Stack[] = [
  { x: -150, z: -110, r: 14, top: 30 },
  { x: 118, z: -70, r: 16, top: 30 },
  { x: 88, z: -95, r: 8, top: 14 },
  { x: 60, z: -240, r: 22, top: 40 },
]

export type Model = 'face' | 'crag' | 'ship' | 'warship'

export interface Prop {
  model: Model
  at: V3
  yaw: number
  scale: number
}

const inChannel = (x: number, z: number): boolean => {
  const l = onSpan(x, z)
  return Math.abs(l.s - BRIDGE.mid) < BRIDGE.radius + 1 && Math.abs(l.off) < 9
}

export function props(): Prop[] {
  const roll = dice(77)
  const out: Prop[] = []
  for (const k of ROCKS) {
    const n = Math.round(k.r * 1.2)
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + roll(-0.2, 0.2)
      const r = outline(k, a) + roll(4, 6)
      const x = k.x + Math.cos(a) * r
      const z = k.z + Math.sin(a) * r
      if (inChannel(x, z) || ground(x, z) > 3) continue
      const yaw = Math.atan2(Math.cos(a), Math.sin(a)) + roll(-0.6, 0.6)
      out.push({ model: i % 2 ? 'face' : 'crag', at: v3(x, -1.6, z), yaw, scale: roll(0.6, 1) })
    }
  }
  out.push(...FLEET)
  return out
}

export const FLEET: Prop[] = [
  { model: 'warship', at: v3(-40, 0.3, 12), yaw: 0.35, scale: 1.1 },
  { model: 'ship', at: v3(74, 0.3, -48), yaw: -0.5, scale: 1.1 },
  { model: 'ship', at: v3(-70, 0.3, -90), yaw: 0.2, scale: 1.3 },
]

interface Banner {
  at: V3
  yaw: number
  w: number
  h: number
}

export function banners(): Banner[] {
  const out: Banner[] = []
  const hang = (cx: number, cz: number, a: number, r: number, y: number, w: number, h: number): void => {
    out.push({ at: v3(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r), yaw: Math.PI / 2 - a, w, h })
  }
  for (const a of [0.93, 2.18, -0.33]) hang(TOWER.x, TOWER.z, a, TOWER.radius + 0.05, TOWER.base + 18, 1.7, 5.5)
  for (const a of [0.6 + 0.63, 0.6 + 1.88]) hang(GATE.at.x, GATE.at.z, a, GATE.radius + 0.1, GATE.base + 11, 1.4, 4)
  for (const s of [BRIDGE.mid - BRIDGE.radius - 1.3, BRIDGE.mid + BRIDGE.radius + 1.3])
    out.push({
      at: SPAN.at(s, BRIDGE.deck - 0.7, BRIDGE.thick / 2 + 0.75),
      yaw: Math.atan2(SPAN.side.x, SPAN.side.z),
      w: 1.5,
      h: 4.5,
    })
  return out
}
