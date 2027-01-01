import {
  Color,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  Scene,
  SphereGeometry,
  Vector3,
} from 'three'
import type { Material, PerspectiveCamera, PointLight, Texture, Vector2 } from 'three'
import { GRAVITY } from '../sim/math.ts'
import type { V3 } from '../sim/math.ts'
import { dice } from '../sim/random.ts'
import { SEA, ground } from '../sim/site.ts'
import type { Triple } from '../world/land.ts'
import type { Sky } from './sky.ts'
import { createSmoke, createSparks, sharedUniforms } from './smoke.ts'

interface Puff {
  p: Vector3
  v: Vector3
  size: number
  grow: number
  age: number
  life: number
  alpha: number
  seed: number
  tint: Triple
  heat: number
  drag: number
  lift: number
  key: number
}

interface Spark {
  p: Vector3
  v: Vector3
  size: number
  age: number
  life: number
  tint: Triple
  fall: number
  stretch: number
}

interface Chip {
  p: Vector3
  v: Vector3
  r: Vector3
  w: Vector3
  size: number
  age: number
  rest: boolean
}

export interface Burst {
  count: number
  spread: number
  speed: number
  size: number
  life: number
  alpha?: number
  grow?: number
  push?: V3
  tint?: Triple
  heat?: number
  drag?: number
  lift?: number
  flat?: number
}

export interface Effects {
  scene: Scene
  solid: Group
  puff(at: V3, b: Burst): void
  sparks(at: V3, count: number, speed: number, push?: V3, size?: number): void
  chips(at: V3, count: number, speed: number, size: number, push?: V3): void
  flash(at: V3, power: number): void
  shell(i: number, at: V3 | null): void
  update(dt: number, eye: Vector3): void
  sync(camera: PerspectiveCamera, size: Vector2): void
  clear(): void
  glare(): number
}

export const DUST: Triple = [0.62, 0.55, 0.47]
export const SOOT: Triple = [0.16, 0.15, 0.14]
export const POWDER: Triple = [0.78, 0.76, 0.73]
export const SPRAY: Triple = [0.95, 0.97, 1]

const PUFFS = 2600
const SPARKS = 900
const CHIPS = 1400
const WIND = new Vector3(1.6, 0, -0.5)

function floorMap(): (x: number, z: number) => number {
  const n = 100
  const h = new Float32Array(n * n)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = ground(i - 30, j - 40)
  return (x, z) => {
    const i = Math.round(x + 30)
    const j = Math.round(z + 40)
    return i < 0 || j < 0 || i >= n || j >= n ? -10 : h[j * n + i]
  }
}

export function createEffects(sky: Sky, depth: Texture, lamp: PointLight, stone: Material): Effects {
  const roll = dice(4242)
  const rnd = (a = -1, b = 1): number => roll(a, b)
  const shared = sharedUniforms(sky, depth)
  const smoke = createSmoke(shared, PUFFS)
  const sparks = createSparks(shared, SPARKS)
  const scene = new Scene()
  scene.add(smoke.mesh, sparks.mesh)
  const solid = new Group()

  const rock = new IcosahedronGeometry(1, 0)
  const pos = rock.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const k = 0.75 + 0.4 * Math.abs(Math.sin(pos.getX(i) * 12.9 + pos.getY(i) * 78.2 + pos.getZ(i) * 37.7))
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.7, pos.getZ(i) * k)
  }
  rock.computeVertexNormals()
  const chips = new InstancedMesh(rock, stone, CHIPS)
  chips.frustumCulled = false
  chips.count = 0
  chips.castShadow = true
  chips.receiveShadow = true
  chips.instanceMatrix.setUsage(DynamicDrawUsage)
  const balls = new InstancedMesh(
    new SphereGeometry(0.2, 12, 8),
    new MeshBasicMaterial({ color: new Color(12, 4, 1.2) }),
    4,
  )
  balls.frustumCulled = false
  balls.count = 0
  solid.add(chips, balls)

  let live: Puff[] = []
  let embers: Spark[] = []
  let bits: Chip[] = []
  let power = 0
  const floor = floorMap()
  const o = new Object3D()
  const dir = (): Vector3 => new Vector3(rnd(), rnd(), rnd()).normalize()
  const vec = (v?: V3): Vector3 => (v ? new Vector3(v.x, v.y, v.z) : new Vector3())

  return {
    scene,
    solid,
    puff(at, b) {
      for (let i = 0; i < b.count; i++) {
        if (live.length >= PUFFS) live.shift()
        const d = dir()
        if (b.flat !== undefined) d.y *= b.flat
        const v = d.clone().multiplyScalar(b.speed * rnd(0.3, 1))
        if (b.push) v.addScaledVector(vec(b.push), rnd(b.lift !== undefined && b.lift < -5 ? 0.25 : 0.5, 1.3))
        const shade = rnd(0.85, 1.12)
        const t = b.tint ?? DUST
        live.push({
          p: vec(at).addScaledVector(d, b.spread * Math.sqrt(rnd(0, 1))),
          v,
          size: b.size * rnd(0.65, 1.35),
          grow: (b.grow ?? 1.8) * rnd(0.7, 1.3),
          age: 0,
          life: b.life * rnd(0.7, 1.3),
          alpha: (b.alpha ?? 0.6) * rnd(0.75, 1.15),
          seed: rnd(0, 1),
          tint: [t[0] * shade, t[1] * shade, t[2] * shade],
          heat: b.heat ?? 0,
          drag: b.drag ?? 1.6,
          lift: b.lift ?? 0.3,
          key: 0,
        })
      }
    },
    sparks(at, count, speed, push, size = 0.12) {
      for (let i = 0; i < count; i++) {
        if (embers.length >= SPARKS) embers.shift()
        const v = dir()
          .multiplyScalar(speed * rnd(0.3, 1.2))
          .addScaledVector(vec(push), rnd(0.4, 1.2))
        const hot = rnd(0.6, 1.4)
        embers.push({
          p: vec(at),
          v,
          size: size * rnd(0.6, 1.5),
          age: 0,
          life: rnd(0.4, 1.6),
          tint: [14 * hot, 5 * hot, 1.2 * hot],
          fall: 9,
          stretch: 0.035,
        })
      }
    },
    chips(at, count, speed, size, push) {
      for (let i = 0; i < count; i++) {
        if (bits.length >= CHIPS) bits.shift()
        const v = dir()
          .multiplyScalar(speed * rnd(0.3, 1.2))
          .addScaledVector(vec(push), rnd(0.4, 1.3))
        bits.push({
          p: vec(at).addScaledVector(dir(), size * 3),
          v,
          r: new Vector3(rnd(0, 6), rnd(0, 6), rnd(0, 6)),
          w: dir().multiplyScalar(rnd(4, 14)),
          size: size * rnd(0.35, 1.5),
          age: 0,
          rest: false,
        })
      }
    },
    flash(at, k) {
      if (k < power * 0.7) return
      power = k
      lamp.position.set(at.x, at.y, at.z)
      shared.glow.set(at.x, at.y, at.z, k)
    },
    shell(i, at) {
      if (!at) {
        balls.count = i
        return
      }
      o.position.set(at.x, at.y, at.z)
      o.rotation.set(0, 0, 0)
      o.scale.setScalar(1)
      o.updateMatrix()
      balls.setMatrixAt(i, o.matrix)
      balls.instanceMatrix.needsUpdate = true
    },
    glare: () => power,
    update(dt, eye) {
      power *= Math.exp(-dt * 7)
      lamp.intensity = power * 260
      shared.glow.w = power * 3
      live = live.filter((p) => (p.age += dt) < p.life)
      for (const p of live) {
        p.v.multiplyScalar(Math.exp(-p.drag * dt))
        p.v.y += p.lift * dt
        p.p.addScaledVector(p.v, dt)
        if (p.lift > -1) p.p.addScaledVector(WIND, dt * Math.min(1, p.age))
        if (p.lift < -1 && p.p.y < SEA - 1) p.age = p.life
        p.heat *= Math.exp(-dt * 3)
        p.key = p.p.distanceToSquared(eye)
      }
      live.sort((a, b) => b.key - a.key)
      const [P, L, T] = smoke.data
      live.forEach((p, i) => {
        const u = p.age / p.life
        const s = p.size * (1 + p.grow * (1 - (1 - u) ** 2.5))
        P.setXYZW(i, p.p.x, p.p.y, p.p.z, s)
        L.setXYZW(i, p.alpha * Math.min(1, u * 12) * (1 - u) ** 1.2, p.seed, u, 0)
        T.setXYZW(i, p.tint[0], p.tint[1], p.tint[2], p.heat)
      })
      smoke.g.instanceCount = live.length
      for (const a of smoke.data) a.needsUpdate = true

      embers = embers.filter((e) => (e.age += dt) < e.life)
      const [E, V, C] = sparks.data
      embers.forEach((e, i) => {
        e.v.multiplyScalar(Math.exp(-dt * 1.2))
        e.v.y -= e.fall * dt
        e.p.addScaledVector(e.v, dt)
        const k = 1 - e.age / e.life
        E.setXYZW(i, e.p.x, e.p.y, e.p.z, e.size)
        V.setXYZW(i, e.v.x, e.v.y, e.v.z, e.stretch)
        C.setXYZW(i, e.tint[0] * k, e.tint[1] * k * k, e.tint[2] * k * k, 0)
      })
      sparks.g.instanceCount = embers.length
      for (const a of sparks.data) a.needsUpdate = true

      bits = bits.filter((c) => (c.age += dt) < 14 && c.p.y > SEA - 0.5)
      bits.forEach((c, i) => {
        if (!c.rest) {
          c.v.y -= GRAVITY * dt
          c.p.addScaledVector(c.v, dt)
          c.r.addScaledVector(c.w, dt)
          const g = floor(c.p.x, c.p.z)
          if (c.p.y < g + c.size * 0.4 && g > SEA) {
            c.p.y = g + c.size * 0.4
            if (c.v.length() < 2.5) c.rest = true
            c.v.set(c.v.x * 0.5, -c.v.y * 0.3, c.v.z * 0.5)
            c.w.multiplyScalar(0.5)
          }
        }
        o.position.copy(c.p)
        o.rotation.set(c.r.x, c.r.y, c.r.z)
        o.scale.setScalar(
          c.size * Math.min(1, (14 - c.age) / 1.5) * Math.min(1, Math.max(0, (c.p.distanceTo(eye) - 15) / 15)),
        )
        o.updateMatrix()
        chips.setMatrixAt(i, o.matrix)
      })
      chips.count = bits.length
      chips.instanceMatrix.needsUpdate = true
    },
    sync: (camera, size) => shared.sync(camera, size),
    clear() {
      live = []
      embers = []
      bits = []
      power = 0
      smoke.g.instanceCount = sparks.g.instanceCount = chips.count = balls.count = 0
    },
  }
}
