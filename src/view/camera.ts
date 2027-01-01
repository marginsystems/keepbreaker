import { Vector3 } from 'three'
import type { PerspectiveCamera } from 'three'
import { ease, smooth } from '../sim/math.ts'
import type { V3 } from '../sim/math.ts'
import { deckPoint } from './deck.ts'

export type Cue = 'barrage' | 'fall'

export interface Rig {
  orbit: number
  zoom: number
  directed: boolean
  onDeck: boolean
  idle: boolean
  shake(k: number): void
  follow(at: V3 | null, weight: number): void
  cue(name: Cue): void
  update(dt: number, time: number): void
  reset(): void
}

interface Take {
  from: Vector3
  to: Vector3
  look: Vector3
  fov: number
  length: number
  track: number
}

const HOME = new Vector3(12, 22.5, 4)
const UP = new Vector3(0, 1, 0)
const EYE = deckPoint(-1.8, 2.2, -4.6)

const TAKES: Record<Cue, Take> = {
  barrage: {
    from: new Vector3(26, 15, 54),
    to: new Vector3(20, 17, 48),
    look: new Vector3(6, 23, 2),
    fov: 50,
    length: 5,
    track: 0,
  },
  fall: {
    from: new Vector3(-14, 16, 74),
    to: new Vector3(2, 14, 66),
    look: new Vector3(13, 23, 4),
    fov: 52,
    length: 12,
    track: 0.35,
  },
}

export function createRig(camera: PerspectiveCamera): Rig {
  const focus = HOME.clone()
  const want = new Vector3()
  const target = new Vector3()
  const eye = new Vector3()
  const look = new Vector3()
  let weight = 0
  let trauma = 0
  let take: Take | null = null
  let since = 0
  let clock = 0
  const rig: Rig = {
    orbit: 0,
    zoom: 0,
    directed: false,
    onDeck: true,
    idle: false,
    shake(k) {
      trauma = Math.min(1.2, trauma + k)
    },
    follow(at, w) {
      if (at) target.set(at.x, Math.max(8, at.y - 4), at.z)
      weight = at ? w : 0
    },
    cue(name) {
      if (!rig.directed) return
      take = TAKES[name]
      since = 0
      focus.copy(take.look)
    },
    update(dt, time) {
      clock += dt
      since += dt
      trauma = Math.max(0, trauma - dt * 1.3)
      const s = trauma * trauma
      let fov = Math.min(75, Math.max(48, (2 * Math.atan(Math.tan(0.6) / camera.aspect) * 180) / Math.PI))
      if (take) {
        const u = smooth(since / take.length) * 0.6 + Math.min(1, since / take.length) * 0.4
        eye.lerpVectors(take.from, take.to, u)
        want.copy(take.look).lerp(target, take.track * weight)
        fov = take.fov
        rig.onDeck = false
      } else if (rig.idle) {
        const a = -0.15 + Math.sin(clock * 0.05) * 0.2
        eye.set(0, -12, 100).applyAxisAngle(UP, a).add(HOME)
        want.set(-1, 0.05, 0).applyAxisAngle(UP, a).multiplyScalar(24).add(HOME)
        rig.onDeck = false
      } else {
        const away = Math.max(rig.zoom, Math.min(1, Math.abs(rig.orbit) * 4))
        eye
          .copy(EYE)
          .sub(HOME)
          .applyAxisAngle(UP, rig.orbit)
          .multiplyScalar(1 - rig.zoom * 0.4)
          .add(HOME)
        eye.y += away * 8 + Math.sin(time * 0.8) * 0.05
        if (rig.directed) eye.addScaledVector(want.copy(HOME).sub(EYE).normalize(), clock * 0.12)
        want.copy(HOME).lerp(target, (rig.directed ? 0.35 : 0.12) * weight)
        rig.onDeck = away === 0
      }
      focus.lerp(want, ease(1.5, dt))
      look.copy(focus)
      if (camera.fov !== fov) {
        camera.fov = fov
        camera.updateProjectionMatrix()
      }
      camera.position.copy(eye)
      camera.lookAt(look)
      camera.rotateX((Math.sin(time * 41) + Math.sin(time * 23.7)) * 0.006 * s)
      camera.rotateY((Math.sin(time * 37.1 + 1) + Math.sin(time * 19.3)) * 0.006 * s)
      camera.rotateZ(Math.sin(time * 0.6) * 0.004 + Math.sin(time * 29) * 0.008 * s)
    },
    reset() {
      focus.copy(HOME)
      trauma = weight = clock = since = 0
      take = null
      rig.orbit = rig.zoom = 0
    },
  }
  return rig
}
