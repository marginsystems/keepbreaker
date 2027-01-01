import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three'
import type { Material, Object3D, Texture } from 'three'
import { STACKS, farLand, props } from '../world/land.ts'
import type { Model, Prop } from '../world/land.ts'
import type { Sheet } from '../world/sheet.ts'
import { buildStacks, loneStack, readScan } from '../world/stacks.ts'
import { WET } from './light.ts'
import type { Extra, Lighting } from './light.ts'
import type { Loader } from './load.ts'
import { standard } from './surfaces.ts'
import type { Surfaces } from './surfaces.ts'

interface Scenery {
  group: Group
  update(time: number): void
}

function sheetGeometry(s: Sheet): BufferGeometry {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(s.position, 3))
  g.setAttribute('normal', new BufferAttribute(s.normal, 3))
  g.setAttribute('uv', new BufferAttribute(s.uv, 2))
  g.setIndex(new BufferAttribute(s.index, 1))
  return g
}

const rock = (turf: Texture, k: number, key: string, tone = 'vec3(1.)'): Extra => ({
  key,
  uniforms: { turf: { value: turf } },
  head: `uniform sampler2D turf;vec3 triW;vec3 triN;float green;`,
  swap: [
    [
      '#include <map_fragment>',
      `triN=normalize(localN);triW=pow(abs(triN),vec3(5.));triW/=dot(triW,vec3(1.));
      vec3 tp=worldP/${(9 * k).toFixed(1)};
      vec3 tq=worldP/${(31 * k).toFixed(1)}+.37;
      vec3 rc=texture2D(map,tp.zy).rgb*triW.x+texture2D(map,tp.xz).rgb*triW.y+texture2D(map,tp.xy).rgb*triW.z;
      vec3 rb=texture2D(map,tq.zy).rgb*triW.x+texture2D(map,tq.xz).rgb*triW.y+texture2D(map,tq.xy).rgb*triW.z;
      rc=mix(rc,rc*rb*7.,.45);
      float strata=cloud(vec2(worldP.y*.35+worldP.x*.05,worldP.z*.04));
      rc*=mix(vec3(.7,.68,.66),vec3(1.15,1.1,1.05),strata);
      rc=mix(vec3(dot(rc,vec3(.3,.59,.11))),rc,.3)*1.25;
      green=smoothstep(.72,.9,triN.y+(cloud(worldP.xz*.15)-.5)*.5)*smoothstep(6.,10.,worldP.y);
      vec3 grass=mix(texture2D(turf,worldP.xz/15.).rgb,texture2D(turf,worldP.zx/47.).rgb,.45);
      diffuseColor.rgb=mix(rc,grass*vec3(.8,.95,1.1),green*.85)*${tone};`,
    ],
    ['#include <roughnessmap_fragment>', 'float roughnessFactor=.93;'],
    [
      '#include <normal_fragment_maps>',
      `vec2 nx=texture2D(normalMap,tp.zy).xy*2.-1.+texture2D(normalMap,tq.zy).xy*2.-1.;
      vec2 ny=texture2D(normalMap,tp.xz).xy*2.-1.;
      vec2 nz=texture2D(normalMap,tp.xy).xy*2.-1.+texture2D(normalMap,tq.xy).xy*2.-1.;
      vec3 bent=normalize(triN+(vec3(0.,nx.y,nx.x)*triW.x+vec3(ny.x,0.,ny.y)*triW.y+vec3(nz.x,nz.y,0.)*triW.z)*(1.-green*.7));
      normal=normalize((viewMatrix*vec4(bent,0.)).xyz);`,
    ],
  ],
  wet: `(${WET})*(1.-green*.6)`,
})

const SCAN: Extra = {
  key: 'scan',
  color: `diffuseColor.rgb=mix(vec3(dot(diffuseColor.rgb,vec3(.3,.59,.11))),diffuseColor.rgb,.55)*vec3(1.2,1.15,1.1);`,
  wet: WET,
}

interface Piece {
  geometry: BufferGeometry
  material: Material
  matrix: Matrix4
}

export function piecesOf(root: Object3D, sharp: number): Piece[] {
  root.updateMatrixWorld(true)
  const out: Piece[] = []
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return
    const m = o.material as Material
    if (m instanceof MeshStandardMaterial) {
      for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = sharp
      if (m.alphaTest > 0) m.alphaToCoverage = true
    }
    out.push({ geometry: o.geometry as BufferGeometry, material: m, matrix: o.matrixWorld.clone() })
  })
  return out
}

export function holder(pieces: Piece[], shadow: boolean): Group {
  const g = new Group()
  for (const k of pieces) {
    const mesh = new Mesh(k.geometry, k.material)
    k.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale)
    mesh.castShadow = mesh.receiveShadow = shadow
    g.add(mesh)
  }
  return g
}

const UP = new Vector3(0, 1, 0)

export async function loadScenery(load: Loader, light: Lighting, surf: Surfaces, sharp: number): Promise<Scenery> {
  const group = new Group()
  const near = standard(surf.strata)
  light.apply(near, 'atlas', rock(surf.turf.map, 1, 'rock'))
  const scan = readScan(await load.bytes('world/scan.bin'))
  const stacks = buildStacks(scan)
  const land = new Mesh(sheetGeometry(stacks.cores), near)
  const wall = standard(surf.scan)
  light.apply(wall, 'probes', SCAN)
  const walls = new Mesh(sheetGeometry(stacks.walls), wall)
  for (const m of [land, walls]) {
    m.castShadow = m.receiveShadow = true
    group.add(m)
  }
  const far = standard(surf.strata)
  light.apply(far, 'open', rock(surf.turf.map, 4, 'farrock', 'vec3(.5,.55,.65)'))
  group.add(new Mesh(sheetGeometry(farLand()), far))
  const mid = standard(surf.strata)
  light.apply(mid, 'open', rock(surf.turf.map, 1.6, 'midrock', 'vec3(.7,.72,.78)'))
  const lone = loneStack(scan)
  const loneWall = standard(surf.scan)
  light.apply(loneWall, 'open', { ...SCAN, key: 'farscan', color: `${SCAN.color}diffuseColor.rgb*=vec3(.62,.64,.7);` })
  const shapes = [sheetGeometry(lone.walls), sheetGeometry(lone.cores)]
  STACKS.forEach((s, i) => {
    const g = new Group()
    g.add(new Mesh(shapes[0], loneWall), new Mesh(shapes[1], mid))
    g.position.set(s.x, -1, s.z)
    g.rotation.y = i * 2.1
    g.scale.set(s.r / 5, s.top / 10.5, s.r / 5)
    group.add(g)
  })

  const list = props()
  const models = [...new Set(list.map((p) => p.model))]
  const loaded = await Promise.all(models.map((m) => load.model(`world/models/${m}.glb`)))
  const ships: Object3D[] = []
  const place = (p: Prop): Matrix4 =>
    new Matrix4().compose(
      new Vector3(p.at.x, p.at.y, p.at.z),
      new Quaternion().setFromAxisAngle(UP, p.yaw),
      new Vector3().setScalar(p.scale),
    )
  models.forEach((model: Model, i) => {
    const scene = loaded[i].scene
    const pieces = piecesOf(scene, sharp)
    const ship = model === 'ship' || model === 'warship'
    const close = !ship
    light.applyAll(scene, close ? 'probes' : 'open', ship ? undefined : SCAN)
    const mine = list.filter((p) => p.model === model)
    if (ship) {
      for (const p of mine) {
        const h = holder(pieces, false)
        place(p).decompose(h.position, h.quaternion, h.scale)
        group.add(h)
        ships.push(h)
      }
      return
    }
    const box = new Box3().setFromObject(scene)
    const c = box.getCenter(new Vector3())
    const shift = new Matrix4().makeTranslation(-c.x, -box.min.y, -c.z)
    for (const k of pieces) {
      const mesh = new InstancedMesh(k.geometry, k.material, mine.length)
      mine.forEach((p, n) => mesh.setMatrixAt(n, place(p).multiply(shift).multiply(k.matrix)))
      mesh.castShadow = mesh.receiveShadow = close
      mesh.computeBoundingSphere()
      group.add(mesh)
    }
  })
  const rest = ships.map((s) => ({ y: s.position.y, q: s.quaternion.clone() }))
  const roll = new Quaternion()
  const keel = new Vector3(1, 0, 0)
  return {
    group,
    update(t) {
      ships.forEach((s, i) => {
        s.position.y = rest[i].y + Math.sin(t * 0.7 + i * 2) * 0.25
        s.quaternion.copy(rest[i].q).multiply(roll.setFromAxisAngle(keel, Math.sin(t * 0.55 + i) * 0.02))
      })
    },
  }
}
