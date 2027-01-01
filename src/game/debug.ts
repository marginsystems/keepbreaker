import type { PerspectiveCamera, Scene, Vector4 } from 'three'
import type { Battle } from '../sim/battle.ts'
import type { World } from '../sim/world.ts'
import type { Lighting } from '../view/light.ts'
import type { Optics } from '../view/optics.ts'
import type { Sky } from '../view/sky.ts'
import type { Triple } from '../world/land.ts'

export interface Fixed {
  eye: Triple
  at: Triple
}

export interface Game {
  world: World
  battle: Battle | null
  scene: Scene
  camera: PerspectiveCamera
  optics: Optics
  light: Lighting
  sky: Sky
  auto: boolean
  fixed: Fixed | null
  exposure: number
  strain: { value: number }
  frame(dt: number, draw?: boolean): void
  audio(seconds: number): Promise<string>
}

export interface Report {
  seconds: number
  standing: number
  bodies: number
  falls: number
  shots: number
  calls: number
  triangles: number
  samples: number
  size: [number, number]
  baked: boolean
}

export interface Hook {
  game: Game
  advance(frames: number, dt: number, draw?: boolean): Report
  shot(quality?: number): string
  report(): Report
  view(eye: Triple | null, at?: Triple): void
  lighting(indirect: number, sun: number): void
}

declare global {
  interface Window {
    siege?: Hook
  }
}

export function expose(game: Game): void {
  const energy = game.sky.sun.intensity
  const report = (): Report => {
    const { world, optics } = game
    return {
      seconds: world.seconds,
      standing: world.structure.standing,
      bodies: world.rubble.chunks.length,
      falls: world.falls,
      shots: world.shots,
      calls: optics.renderer.info.render.calls,
      triangles: optics.renderer.info.render.triangles,
      samples: optics.samples,
      size: [optics.size.x, optics.size.y],
      baked: game.light.info !== null,
    }
  }
  window.siege = {
    game,
    report,
    advance(frames, dt, draw = false) {
      for (let i = 0; i < frames; i++) game.frame(dt, draw && i === frames - 1)
      return report()
    },
    shot(quality = 0.9) {
      game.frame(0)
      return game.optics.renderer.domElement.toDataURL('image/jpeg', quality)
    },
    view(eye, at) {
      game.fixed = eye && at ? { eye, at } : null
    },
    lighting(indirect, sun) {
      ;(game.light.uniforms.fieldScale.value as Vector4).w = indirect
      game.sky.sun.intensity = game.sky.near.intensity = energy * sun
    },
  }
}
