import { BoxGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, SphereGeometry } from 'three'
import type { Material, MeshStandardMaterial, Object3D } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Battle, Post } from '../sim/battle.ts'
import type { Lighting } from './light.ts'
import type { Loader } from './load.ts'
import { holder, piecesOf } from './scenery.ts'
import { standard } from './surfaces.ts'
import type { Surfaces } from './surfaces.ts'

interface Posts {
  group: Group
  update(b: Battle | null, time: number): void
}

function balcony(): BoxGeometry[] {
  const parts = [new BoxGeometry(3.6, 0.3, 3).translate(0, -1, -0.6)]
  for (const x of [-1.3, 1.3]) parts.push(new BoxGeometry(0.3, 0.3, 3.2).rotateX(-0.75).translate(x, -2.1, -1))
  for (const x of [-1.7, 1.7]) parts.push(new BoxGeometry(0.18, 1, 0.18).translate(x, -0.4, 0.8))
  return parts
}

function clone(root: Object3D, tint: Color, glow: Color, light: Lighting, key: string): MeshStandardMaterial[] {
  const made: MeshStandardMaterial[] = []
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return
    const m = (o.material as MeshStandardMaterial).clone()
    m.color.multiply(tint)
    m.emissive.copy(glow)
    light.apply(m, 'probes', { key, wet: '.3', gloss: 0.3 })
    o.material = m as Material
    made.push(m)
  })
  return made
}

export async function loadPosts(
  load: Loader,
  light: Lighting,
  surf: Surfaces,
  sharp: number,
  list: Post[],
): Promise<Posts> {
  const [cannon, barrel] = await Promise.all(['cannon', 'barrel'].map((m) => load.model(`world/models/${m}.glb`)))
  const group = new Group()
  const wood = standard(surf.timber)
  wood.color.setRGB(2.2, 1.9, 1.6)
  light.apply(wood, 'probes', { key: 'balcony', wet: '.4', gloss: 0.3 })
  const deck = mergeGeometries(balcony())
  const kegs = holder(piecesOf(barrel.scene, sharp), true)
  const red = clone(kegs, new Color(1.5, 0.6, 0.45), new Color(0.1, 0.02, 0.005), light, 'keg')
  const kegPieces = piecesOf(kegs, sharp)
  const gunPieces = piecesOf(cannon.scene, sharp)
  const guns = holder(gunPieces, true)
  clone(guns, new Color(1.3, 1.2, 1.1), new Color(0, 0, 0), light, 'battery')
  const battery = piecesOf(guns, sharp)

  const held = list.map((p) => {
    const g = new Group()
    g.position.set(p.at.x, p.at.y, p.at.z)
    g.rotation.y = Math.atan2(p.out.x, p.out.z)
    const base = new Mesh(deck, wood)
    base.castShadow = base.receiveShadow = true
    g.add(base)
    if (p.kind === 'powder') {
      for (const [x, y, z] of [
        [-0.7, -0.85, 0],
        [0.7, -0.85, 0.1],
        [0, -0.85, -0.9],
        [0, 0.55, -0.3],
      ]) {
        const k = holder(kegPieces, true)
        k.scale.setScalar(1.6)
        k.position.set(x, y, z)
        k.rotation.y = x * 3 + y
        g.add(k)
      }
    } else {
      const k = holder(battery, true)
      k.scale.setScalar(1.7)
      k.position.y = -0.85
      g.add(k)
    }
    group.add(g)
    return g
  })

  const fire = new InstancedMesh(
    new SphereGeometry(0.9, 16, 12),
    new MeshBasicMaterial({ color: new Color(16, 4, 0.8) }),
    8,
  )
  fire.frustumCulled = false
  fire.count = 0
  group.add(fire)
  const m = new Matrix4()
  return {
    group,
    update(b, time) {
      held.forEach((g, i) => (g.visible = !!b && b.posts[i].alive))
      const pulse = 0.07 + 0.05 * Math.sin(time * 4)
      for (const r of red) r.emissive.setRGB(pulse, pulse * 0.3, pulse * 0.05)
      const balls = b?.balls ?? []
      fire.count = Math.min(8, balls.length)
      for (let i = 0; i < fire.count; i++) {
        const p = balls[i].p
        fire.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z))
      }
      fire.instanceMatrix.needsUpdate = true
    },
  }
}
