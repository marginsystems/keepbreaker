import type { Quat, V3 } from './math.ts'

export type Stuff = 'stone' | 'trim' | 'dark' | 'timber' | 'slate' | 'iron'

export interface Stone {
  at: V3
  half: V3
  turn: Quat
  stuff: Stuff
  taper: number
  wedge: number
  mass: number
  anchored: boolean
  part: number
  cell: number
  grain: number
}

export interface Bond {
  a: number
  b: number
  area: number
  rise: number
}

export interface Arch {
  ring: number[]
  slices: number[][]
  left: number[]
  right: number[]
  load: number[]
}

export interface Masonry {
  stones: Stone[]
  bonds: Bond[]
  arches: Arch[]
}

export interface Controls {
  aim: V3 | null
  fire: boolean
  heavy?: boolean
  chase?: number
}

export type SimEvent =
  | { type: 'fire'; at: V3; dir: V3 }
  | { type: 'blast'; at: V3; dir: V3; normal: V3; stones: number }
  | { type: 'miss'; at: V3; water: boolean }
  | { type: 'crack'; at: V3; strength: number }
  | { type: 'topple'; at: V3; mass: number; dir: V3 }
  | { type: 'impact'; at: V3; strength: number; mass: number }
  | { type: 'splash'; at: V3; strength: number }
