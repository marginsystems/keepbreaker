import RAPIER from '@dimforge/rapier3d-compat'
import type { Collider, ColliderDesc, RigidBody } from '@dimforge/rapier3d-compat'
import { GRAVITY, STEP, add, along, rotate, sub, v3 } from './math.ts'
import type { Quat, V3 } from './math.ts'
import { ground } from './site.ts'
import type { Stone } from './types.ts'

const GROUND = { x0: -30, z0: -40, size: 100, n: 160 }

let ready: Promise<void> | null = null
export const prepare = (): Promise<void> => (ready ??= RAPIER.init())

export interface Hit {
  at: V3
  normal: V3
  far: number
  collider: number
}

export interface Physics {
  world: RAPIER.World
  land: number
  cast(from: V3, dir: V3, far: number, keep?: (collider: number) => boolean): Hit | null
}

const copy = (v: V3): V3 => v3(v.x, v.y, v.z)

function landMesh(): ColliderDesc {
  const { x0, z0, size, n } = GROUND
  const pos = new Float32Array((n + 1) * (n + 1) * 3)
  const idx = new Uint32Array(n * n * 6)
  let k = 0
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const x = x0 + (i / n) * size
      const z = z0 + (j / n) * size
      pos.set([x, ground(x, z), z], (j * (n + 1) + i) * 3)
      if (i < n && j < n) {
        const a = j * (n + 1) + i
        const b = a + n + 1
        idx.set([a, b, a + 1, a + 1, b, b + 1], k)
        k += 6
      }
    }
  return RAPIER.ColliderDesc.trimesh(pos, idx, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.8)
}

export function createPhysics(): Physics {
  const world = new RAPIER.World(v3(0, -GRAVITY, 0))
  world.timestep = STEP
  world.numSolverIterations = 3
  const land = world.createCollider(landMesh()).handle
  const ray = new RAPIER.Ray(v3(), v3(0, -1, 0))
  return {
    world,
    land,
    cast(from, dir, far, keep) {
      ray.origin = from
      ray.dir = dir
      const h = world.castRayAndGetNormal(
        ray,
        far,
        true,
        undefined,
        undefined,
        undefined,
        undefined,
        keep && ((c) => keep(c.handle)),
      )
      if (!h) return null
      return {
        at: along(from, dir, h.timeOfImpact),
        normal: copy(h.normal),
        far: h.timeOfImpact,
        collider: h.collider.handle,
      }
    },
  }
}

function boxOf(s: Stone, shrink: number): V3 {
  const k = (1 + s.taper) / 2
  const w = (1 + s.wedge) / 2
  return v3(
    Math.max(0.08, s.half.x * k * w - shrink),
    Math.max(0.08, s.half.y - shrink),
    Math.max(0.08, s.half.z - shrink),
  )
}

export function box(s: Stone, at: V3, q: Quat, shrink: number): ColliderDesc {
  const h = boxOf(s, shrink)
  return RAPIER.ColliderDesc.cuboid(h.x, h.y, h.z)
    .setTranslation(at.x, at.y, at.z)
    .setRotation(q)
    .setMass(s.mass)
    .setFriction(0.7)
    .setRestitution(0.05)
}

export function lump(stones: readonly Stone[], ids: number[], origin: V3, shrink: number): ColliderDesc | null {
  const pts = new Float32Array(ids.length * 24)
  let mass = 0
  let k = 0
  for (const i of ids) {
    const s = stones[i]
    mass += s.mass
    const h = boxOf(s, shrink)
    for (let c = 0; c < 8; c++) {
      const o = rotate(s.turn, v3(c & 1 ? h.x : -h.x, c & 2 ? h.y : -h.y, c & 4 ? h.z : -h.z))
      const p = sub(add(s.at, o), origin)
      pts[k++] = p.x
      pts[k++] = p.y
      pts[k++] = p.z
    }
  }
  const d = RAPIER.ColliderDesc.convexHull(pts)
  return d ? d.setMass(mass).setFriction(0.7).setRestitution(0.02) : null
}

export function spawn(p: Physics, at: V3, q: Quat, v: V3, w: V3, kinematic = false): RigidBody {
  const d = kinematic ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.dynamic()
  return p.world.createRigidBody(
    d
      .setTranslation(at.x, at.y, at.z)
      .setRotation(q)
      .setLinvel(v.x, v.y, v.z)
      .setAngvel(w)
      .setLinearDamping(0.02)
      .setAngularDamping(0.15),
  )
}

export function free(body: RigidBody, v: V3, w: V3): void {
  body.setBodyType(RAPIER.RigidBodyType.Dynamic, true)
  body.recomputeMassPropertiesFromColliders()
  body.setLinvel(v, true)
  body.setAngvel(w, true)
}

export interface Touch {
  other: Collider
  at: V3
  impulse: number
}

export function touches(p: Physics, c: Collider): Touch[] {
  const out: Touch[] = []
  p.world.contactPairsWith(c, (o) => {
    let impulse = 0
    let at: V3 | null = null
    p.world.contactPair(c, o, (m) => {
      for (let i = 0; i < m.numContacts(); i++) impulse += m.contactImpulse(i)
      if (!at && m.numSolverContacts() > 0) {
        const q = m.solverContactPoint(0)
        if (q) at = copy(q)
      }
    })
    if (at) out.push({ other: o, at, impulse })
  })
  return out
}
