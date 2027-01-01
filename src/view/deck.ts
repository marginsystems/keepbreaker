import { BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, SphereGeometry, Vector3 } from 'three'
import type { BufferGeometry, Material, Object3D } from 'three'
import { GUN } from '../sim/cannon.ts'
import { ease } from '../sim/math.ts'
import type { V3 } from '../sim/math.ts'
import { SHIP } from '../sim/site.ts'
import type { Extra, Lighting } from './light.ts'
import type { Loader } from './load.ts'
import { holder, piecesOf } from './scenery.ts'
import { standard } from './surfaces.ts'
import type { Surfaces } from './surfaces.ts'

const DECK = { at: new Vector3(SHIP.x, SHIP.deck, SHIP.z), yaw: Math.atan2(14 - SHIP.x, 4 - SHIP.z), scale: 1.5 }

const LIFT = 0.9

const DAMP: Extra = {
  key: 'damp',
  aboard: true,
  gloss: 0.22,
  wet: '.35+.65*smoothstep(.35,.65,cloud(worldP.xz*1.3+worldP.y*.7))',
}
const OILED: Extra = { key: 'oiled', aboard: true, gloss: 0.2, wet: '.45+.4*cloud(worldP.xz*4.+worldP.y*3.)' }
const PLANKS: Extra = {
  key: 'planks',
  aboard: true,
  gloss: 0.06,
  head: 'float pool;',
  swap: [
    [
      '#include <map_fragment>',
      'vec2 pu=localP.xz*.45;diffuseColor.rgb*=texture2D(map,pu).rgb;pool=smoothstep(.5,.6,cloud(localP.xz*.9+3.));',
    ],
    ['#include <roughnessmap_fragment>', 'float roughnessFactor=texture2D(roughnessMap,pu).g;'],
    [
      '#include <normal_fragment_maps>',
      `vec3 pn=texture2D(normalMap,pu).xyz*2.-1.;pn.xy*=1.-pool*.95;
      vec3 pw=normalize(vec3(pn.x,pn.z,-pn.y));
      if(localN.y>.5)normal=normalize((viewMatrix*vec4(pw,0.)).xyz);`,
    ],
  ],
  wet: 'max(.55,pool)',
}

export interface Deck {
  group: Group
  muzzle: Vector3
  kick(): void
  update(dt: number, aim: V3): void
}

export function deckPoint(x: number, y: number, z: number): Vector3 {
  return new Vector3(x, y, z).applyAxisAngle(new Vector3(0, 1, 0), DECK.yaw).add(DECK.at)
}

export async function loadDeck(load: Loader, light: Lighting, surf: Surfaces, sharp: number): Promise<Deck> {
  const [cannon, ship, barrel] = await Promise.all(
    ['cannon', 'warship', 'barrel'].map((m) => load.model(`world/models/${m}.glb`)),
  )
  const group = new Group()
  group.position.copy(DECK.at)
  group.rotation.y = DECK.yaw

  const hull = holder(piecesOf(ship.scene, sharp), true)
  light.applyAll(ship.scene, 'open', DAMP)
  hull.position.set(-4.2, -2.95 - LIFT, -1.2)
  hull.traverse((o) => {
    if (o instanceof Mesh && !(o.material as Material).name.includes('hull')) o.visible = false
  })
  group.add(hull)

  const iron = standard(surf.grit, 0.5)
  iron.color.setRGB(0.12, 0.12, 0.12)
  iron.metalness = 0.7
  light.apply(iron, 'open', OILED)
  const balls = new InstancedMesh(new SphereGeometry(0.12, 16, 12), iron, 14)
  let b = 0
  for (let l = 0; l < 3; l++)
    for (let i = 0; i < 3 - l; i++)
      for (let j = 0; j < 3 - l; j++)
        balls.setMatrixAt(
          b++,
          new Matrix4().makeTranslation(1.15 + (i + l / 2) * 0.24, 0.12 + l * 0.17, 0.5 + (j + l / 2) * 0.24),
        )
  balls.castShadow = balls.receiveShadow = true
  group.add(balls)
  const kegs = piecesOf(barrel.scene, sharp)
  light.applyAll(barrel.scene, 'open', DAMP)
  for (const [x, z] of [
    [2.5, 0.6],
    [-2.1, 0.9],
  ]) {
    const h = holder(kegs, true)
    h.position.set(x, -LIFT, z)
    h.rotation.y = x
    group.add(h)
  }

  const wood = standard(surf.timber)
  wood.color.setRGB(2.6, 2.3, 2)
  light.apply(wood, 'open', PLANKS)
  const stage = new Mesh(new BoxGeometry(3.4, LIFT + 0.2, 4.4), wood)
  stage.position.set(0.2, -(LIFT + 0.2) / 2, -0.6)
  stage.receiveShadow = true
  group.add(stage)

  const gun = new Group()
  const slide = new Group()
  const tilt = new Group()
  gun.add(slide)
  slide.scale.setScalar(DECK.scale)
  group.add(gun)
  const pivot = new Vector3(0, 0.6, 0.42)
  tilt.position.copy(pivot)
  slide.add(tilt)
  piecesOf(cannon.scene, sharp)
  light.applyAll(cannon.scene, 'open', OILED)
  cannon.scene.traverse((o: Object3D) => {
    if (!(o instanceof Mesh)) return
    const m = new Mesh(o.geometry as BufferGeometry, o.material as Material)
    o.matrixWorld.decompose(m.position, m.quaternion, m.scale)
    m.castShadow = m.receiveShadow = true
    let name = o.name
    for (let p = o.parent; p && !name.includes('barrel'); p = p.parent) name = p.name
    if (name.includes('barrel')) {
      m.position.sub(pivot)
      tilt.add(m)
    } else slide.add(m)
  })

  const muzzle = new Vector3(GUN.muzzle.x, GUN.muzzle.y, GUN.muzzle.z)
  let back = 0
  let yaw = 0
  let pitch = 0.15
  const local = new Vector3()
  return {
    group,
    muzzle,
    kick() {
      back = 1
    },
    update(dt, aim) {
      back = Math.max(0, back - dt * 1.1)
      group.updateMatrixWorld()
      local.set(aim.x, aim.y, aim.z)
      group.worldToLocal(local)
      const k = ease(5, dt)
      yaw += (Math.max(-0.7, Math.min(0.7, Math.atan2(local.x, local.z))) - yaw) * k
      pitch += (Math.max(0, Math.min(0.35, Math.atan2(local.y, Math.hypot(local.x, local.z)) + 0.05)) - pitch) * k
      gun.rotation.y = yaw
      tilt.rotation.x = -pitch - back * back * 0.05
      slide.position.z = -0.8 * Math.sin(Math.min(1, back) * Math.PI * 0.5) ** 2
      group.updateMatrixWorld()
      tilt.localToWorld(muzzle.set(0, 0, 1.25))
    },
  }
}
