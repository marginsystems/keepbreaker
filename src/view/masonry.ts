import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshDepthMaterial,
  Quaternion,
  RGBADepthPacking,
  Vector3,
} from 'three'
import type { IUniform } from 'three'
import { rotate } from '../sim/math.ts'
import type { V3 } from '../sim/math.ts'
import type { Stone, Stuff } from '../sim/types.ts'
import type { World } from '../sim/world.ts'
import { blockMesh } from '../world/block.ts'
import { facesOf } from '../world/faces.ts'
import type { Extra, Lighting } from './light.ts'
import { standard } from './surfaces.ts'
import type { Maps, Surfaces } from './surfaces.ts'

interface Masonry {
  group: Group
  update(w: World, blend: number, time: number): void
  reset(w: World): void
  showStrain: { value: number }
}

const SHAPE_HEAD = `attribute vec3 pull;attribute vec4 iShape;attribute vec4 iLook;
vec3 shaped(){
  vec3 h=iShape.xyz;
  float c=min(iLook.w,min(h.x,min(h.y,h.z))*.45);
  vec3 p=position*(h-min(pull*c,h*.6));
  float tz=p.z/h.z*.5+.5,ty=p.y/h.y*.5+.5;
  p.x*=mix(iShape.w,1.,tz)*mix(1.,iLook.x,ty);
  return p;
}`

const VERT_HEAD = `${SHAPE_HEAD}
attribute vec4 iRest;attribute vec4 iOut;attribute vec4 iIn;attribute vec4 iState;
varying vec4 vShape;varying vec4 vLook;varying vec3 vRest;varying vec4 vOut;varying vec4 vIn;varying vec4 vState;
varying vec3 vX;varying vec3 vY;varying vec3 vZ;`

const VERT = `transformed=shaped();
vShape=iShape;vLook=iLook;vOut=iOut;vIn=iIn;vState=iState;
mat3 basis=mat3(instanceMatrix);
vX=basis[0];vY=basis[1];vZ=basis[2];
vRest=iRest.xyz+(iRest.w>.5?vec3(transformed.x,transformed.y,0.):transformed);`

const HEAD = `
varying vec4 vShape;varying vec4 vLook;varying vec3 vRest;varying vec4 vOut;varying vec4 vIn;varying vec4 vState;
varying vec3 vX;varying vec3 vY;varying vec3 vZ;
uniform sampler2D crackMap,crackNormal;uniform float showStrain;
vec3 fn;vec2 fuv;vec3 ft;vec3 fb;float edge;float outer;float harm;float worldUp;`

function project(scale: number, aligned: boolean): string {
  return `
  fn=normalize(localN);vec3 an=abs(fn);
  if(an.z>=an.x&&an.z>=an.y){ft=vec3(sign(fn.z),0.,0.);fb=vec3(0.,1.,0.);}
  else if(an.x>=an.y){ft=vec3(0.,0.,-sign(fn.x));fb=vec3(0.,1.,0.);}
  else{ft=vec3(1.,0.,0.);fb=vec3(0.,0.,-sign(fn.y));}
  vec2 q=vec2(dot(localP,ft),dot(localP,fb));
  ${aligned ? 'fuv=vec2(vRest.x+vRest.z,vRest.y)' : 'fuv=q'} /${scale.toFixed(2)}${aligned ? '' : '+vec2(vLook.y*7.31,vLook.y*3.17)'};
  vec3 gap=vShape.xyz-abs(localP);
  float g1=min(gap.x,min(gap.y,gap.z)),g3=max(gap.x,max(gap.y,gap.z)),g2=gap.x+gap.y+gap.z-g1-g3;
  edge=1.-smoothstep(0.,.12,g2);
  vec3 axis=vOut.w>1.5?vec3(0.,1.,0.):vec3(0.,0.,vOut.w);
  outer=dot(fn,axis);worldUp=(mat3(vX,vY,vZ)*fn).y;
  harm=clamp(vState.x,0.,1.);
  vec3 base=texture2D(map,fuv).rgb;`
}

const STONE = `${project(1.7, false)}
  float lum=dot(base,vec3(.3,.59,.11));
  vec3 col=mix(vec3(lum),base,.7)*1.2;
  float tone=fract(vLook.y*13.7);
  col*=mix(vec3(.78,.77,.76),vec3(1.16,1.1,1.02),tone);
  if(vLook.z>1.5)col*=vec3(.62,.62,.64);else if(vLook.z>.5)col=mix(col,vec3(lum)*1.5,.5)*vec3(1.12,1.08,1.02);
  vec2 wide=vec2(vRest.x*.9+vRest.z*.7,vRest.y);
  float macro=cloud(wide*.18);
  col*=mix(vec3(.7,.7,.72),vec3(1.15,1.1,1.04),macro);
  float streak=cloud(vec2(wide.x*1.3,wide.y*.09));
  col*=mix(.72,1.05,smoothstep(.35,.7,streak));
  float moss=smoothstep(.55,.75,cloud(wide*.4+9.))*(1.-smoothstep(11.,22.,vRest.y));
  col=mix(col,col*vec3(.7,.8,.5),moss*.6);
  col*=1.-edge*.3*(1.-vState.y);
  vec3 fresh=texture2D(crackMap,fuv*1.3).rgb;
  float fl=dot(fresh,vec3(.3,.59,.11));
  vec3 raw=mix(vec3(fl),fresh,.3)*vec3(1.05,.98,.9);
  float side=1.-smoothstep(.3,.8,abs(outer));
  col=mix(col,raw*1.1,max(side*.8,harm*.7)*step(.01,vState.y+harm));
  float vein=smoothstep(.55,.2,fl*2.2);
  col*=1.-harm*vein*.75;
  col=mix(col,vec3(.03,.028,.026),vState.w*.8*(.6+.4*macro));
  diffuseColor.rgb=col;`

const plain = (scale: number, tint: string, aligned: boolean): string => `${project(scale, aligned)}
  vec3 col=base*${tint}*${aligned ? 'mix(.7,1.3,cloud(fuv*2.3))*(.8+.5*smoothstep(.05,.3,dot(base,vec3(.33))))' : 'mix(.85,1.12,fract(vLook.y*13.7))'};
  col=mix(col,vec3(.03,.028,.026),vState.w*.8);
  diffuseColor.rgb=col*(1.-harm*.4);`

const NORMAL = (bump: number, cracked: boolean): string => `
  vec3 tn=texture2D(normalMap,fuv).xyz*2.-1.;
  ${cracked ? 'tn=mix(tn,texture2D(crackNormal,fuv*1.3).xyz*2.-1.,max(harm,(1.-smoothstep(.3,.8,abs(outer)))*vState.y));' : ''}
  vec3 ln=normalize(fn+(ft*tn.x+fb*tn.y)*${bump.toFixed(2)});
  normal=normalize((viewMatrix*vec4(mat3(vX,vY,vZ)*ln,0.)).xyz);`

const ROUGH = (k: number): string =>
  `float roughnessFactor=clamp(texture2D(roughnessMap,fuv).g*${k.toFixed(2)},.55,1.);`

const GATHER = `
  vec3 held=mix(mix(vIn.rgb,vOut.rgb,.6),outer>0.?vOut.rgb:vIn.rgb,abs(outer));
  vec3 faceN=normalize(mat3(vX,vY,vZ)*(outer<0.?-axis:axis));
  float along=openAt(worldP+worldN*1.2,faceN);
  held*=clamp((dot(baked,vec3(.2126,.7152,.0722))+.02)/(along+.02),.55,1.8);
  held=mix(held,max(held,baked*.7),vIn.w);
  baked=mix(held,baked,vState.y)*(1.-edge*.25);`

const STRAIN = `
  if(showStrain>.5&&vState.y<.5){
    float s=clamp(vState.z,0.,1.5);
    vec3 heat=mix(vec3(.05,.25,.9),mix(vec3(1.,.75,.1),vec3(1.,.08,.03),smoothstep(.7,1.1,s)),smoothstep(.2,.7,s));
    totalEmissiveRadiance+=heat*(.15+s*.9);
  }`

interface Family {
  key: string
  maps: Maps
  color: string
  bump: number
  rough: number
  bevel: number
  chip: number
  variants: number
  cracked: boolean
  wet: string
  metal?: number
}

interface Batch {
  mesh: InstancedMesh
  ids: number[]
  state: InstancedBufferAttribute
  inner: InstancedBufferAttribute
}

const KIND: Record<Stuff, number> = { stone: 0, trim: 1, dark: 2, timber: 0, slate: 0, iron: 0 }

function geometry(seed: number, chip: number): BufferGeometry {
  const b = blockMesh(seed, chip)
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(b.position, 3))
  g.setAttribute('pull', new BufferAttribute(b.pull, 3))
  g.setAttribute('normal', new BufferAttribute(b.normal, 3))
  g.setIndex(new BufferAttribute(b.index, 1))
  return g
}

function guess(s: Stone, axis: V3, sky: Vector3): [number[], number[]] {
  const n = rotate(s.turn, axis)
  const k = (y: number): number => 0.35 + 0.65 * (y * 0.5 + 0.5)
  const out = [sky.x * k(n.y), sky.y * k(n.y), sky.z * k(n.y)]
  const inside = s.part >= 0 ? 0.18 : 0.7
  return [out, out.map((v) => v * inside)]
}

export function createMasonry(stones: readonly Stone[], surf: Surfaces, light: Lighting): Masonry {
  const group = new Group()
  const showStrain = { value: 0 }
  const families: Record<string, Family> = {
    stone: {
      key: 'stone',
      maps: surf.stone,
      color: STONE,
      bump: 1.3,
      rough: 1,
      bevel: 0.025,
      chip: 0.6,
      variants: 4,
      cracked: true,
      wet: `max(1.-smoothstep(2.,9.,worldP.y+macro*4.),max((1.-smoothstep(.35,.55,streak))*.6,smoothstep(.6,.9,worldUp)*.6*smoothstep(.35,.6,macro)))*(1.-harm)`,
    },
    slate: {
      key: 'slate',
      wet: '.35+.5*cloud(fuv*1.3)',
      maps: surf.slate,
      color: plain(3.2, 'vec3(.42,.47,.58)', true),
      bump: 2,
      rough: 1.1,
      bevel: 0.005,
      chip: 0,
      variants: 1,
      cracked: false,
    },
    timber: {
      key: 'timber',
      wet: '.3',
      maps: surf.timber,
      color: plain(2, 'vec3(2.,1.8,1.6)', false),
      bump: 1,
      rough: 1,
      bevel: 0.02,
      chip: 0.5,
      variants: 1,
      cracked: false,
    },
    iron: {
      key: 'iron',
      wet: '.5',
      maps: surf.grit,
      color: plain(1, 'vec3(.25,.22,.2)', false),
      bump: 0.3,
      rough: 0.6,
      bevel: 0.02,
      chip: 0,
      variants: 1,
      cracked: false,
      metal: 0.8,
    },
  }
  const familyOf = (s: Stuff): string => (s in families ? s : 'stone')
  const sky = light.uniforms.openSky.value as Vector3
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking })
  depth.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${SHAPE_HEAD}`)
      .replace('#include <begin_vertex>', 'vec3 transformed=shaped();')
  }
  depth.customProgramCacheKey = () => 'siege-depth'

  const batches: Batch[] = []
  const where = new Int32Array(stones.length * 2)
  for (const fam of Object.values(families)) {
    const mat = standard(fam.maps)
    mat.metalness = fam.metal ?? 0
    const uniforms: Record<string, IUniform> = {
      crackMap: { value: surf.broken.map },
      crackNormal: { value: surf.broken.normalMap },
      showStrain,
    }
    const extra: Extra = {
      key: `block-${fam.key}`,
      vertexHead: VERT_HEAD,
      vertex: VERT,
      head: HEAD,
      uniforms,
      gather: GATHER,
      wet: fam.wet,
      swap: [
        ['#include <map_fragment>', fam.color],
        ['#include <roughnessmap_fragment>', ROUGH(fam.rough)],
        ['#include <normal_fragment_maps>', NORMAL(fam.bump, fam.cracked)],
        ['#include <emissivemap_fragment>', STRAIN],
      ],
    }
    light.apply(mat, 'probes', extra)
    for (let v = 0; v < fam.variants; v++) {
      const ids: number[] = []
      stones.forEach((s, i) => {
        if (familyOf(s.stuff) === fam.key && i % fam.variants === v) ids.push(i)
      })
      if (!ids.length) continue
      const g = geometry(v * 31 + 5, fam.chip)
      const attr = (name: string): InstancedBufferAttribute => {
        const a = new InstancedBufferAttribute(new Float32Array(ids.length * 4), 4)
        g.setAttribute(name, a)
        return a
      }
      const shape = attr('iShape')
      const look = attr('iLook')
      const rest = attr('iRest')
      const out = attr('iOut')
      const inner = attr('iIn')
      const state = attr('iState')
      state.setUsage(DynamicDrawUsage)
      inner.setUsage(DynamicDrawUsage)
      ids.forEach((i, k) => {
        const s = stones[i]
        const f = facesOf(s)
        shape.setXYZW(k, s.half.x, s.half.y, s.half.z, s.taper)
        look.setXYZW(k, s.wedge, s.grain, KIND[s.stuff], fam.bevel)
        if (s.stuff === 'slate') {
          const n = rotate(s.turn, { x: 0, y: 0, z: 1 })
          rest.setXYZW(k, -Math.atan2(n.z, n.x) * 3.5, s.at.y * 1.05, 0, 1)
        } else rest.setXYZW(k, s.at.x, s.at.y, s.at.z, 0)
        const b = light.stones
        const [o, n] = b
          ? [Array.from(b.subarray(i * 6, i * 6 + 3)), Array.from(b.subarray(i * 6 + 3, i * 6 + 6))]
          : guess(s, f.out, sky)
        out.setXYZW(k, o[0], o[1], o[2], f.out.y ? 2 : f.out.z)
        inner.setXYZW(k, n[0], n[1], n[2], 0)
        where[i * 2] = batches.length
        where[i * 2 + 1] = k
      })
      const mesh = new InstancedMesh(g, mat, ids.length)
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      mesh.customDepthMaterial = depth
      mesh.castShadow = mesh.receiveShadow = true
      mesh.frustumCulled = false
      group.add(mesh)
      batches.push({ mesh, ids, state, inner })
    }
  }

  const m = new Matrix4()
  const p = new Vector3()
  const q = new Quaternion()
  const q2 = new Quaternion()
  const one = new Vector3(1, 1, 1)
  const drawn = new Uint8Array(stones.length)
  const shaking = new Uint8Array(stones.length)
  const scorch = new Float32Array(stones.length)

  const place = (w: World, i: number, t: number, shake: number, time: number): void => {
    const a = w.rubble.before
    const b = w.rubble.pose
    const k = i * 7
    p.set(a[k] + (b[k] - a[k]) * t, a[k + 1] + (b[k + 1] - a[k + 1]) * t, a[k + 2] + (b[k + 2] - a[k + 2]) * t)
    if (shake > 0) p.x += Math.sin(time * 70 + i) * shake
    q.set(a[k + 3], a[k + 4], a[k + 5], a[k + 6])
    q2.set(b[k + 3], b[k + 4], b[k + 5], b[k + 6])
    q.slerp(q2, t)
    batches[where[i * 2]].mesh.setMatrixAt(where[i * 2 + 1], m.compose(p, q, one))
  }
  const flush = (): void => {
    for (const b of batches) {
      b.mesh.instanceMatrix.needsUpdate = true
      b.state.needsUpdate = true
      b.inner.needsUpdate = true
    }
  }
  let frame = 0
  return {
    group,
    showStrain,
    reset(w) {
      drawn.fill(0)
      scorch.fill(0)
      for (let i = 0; i < stones.length; i++) {
        place(w, i, 1, 0, 0)
        const b = batches[where[i * 2]]
        b.state.setXYZW(where[i * 2 + 1], 0, 0, w.structure.strain[i], 0)
        b.inner.setW(where[i * 2 + 1], 0)
      }
      flush()
    },
    update(w, t, time) {
      const st = w.structure
      const slow = frame++ % 6 === 0
      const f = w.frame
      for (let i = 0; i < stones.length; i++) {
        const b = batches[where[i * 2]]
        const k = where[i * 2 + 1]
        if (w.rubble.moved[i]) {
          const o = i * 7
          const A = w.rubble.before
          const B = w.rubble.pose
          if (
            drawn[i] > 2 &&
            A[o] === B[o] &&
            A[o + 1] === B[o + 1] &&
            A[o + 2] === B[o + 2] &&
            A[o + 3] === B[o + 3] &&
            A[o + 4] === B[o + 4] &&
            A[o + 5] === B[o + 5] &&
            A[o + 6] === B[o + 6]
          )
            continue
          drawn[i] = A[o] === B[o] && A[o + 1] === B[o + 1] ? Math.min(3, drawn[i] + 1) : 1
          place(w, i, t, 0, time)
          const free = w.rubble.moved[i] > 1
          b.state.setXYZW(k, free ? 0.25 : st.wear[i], free ? 1 : 0, 0, scorch[i])
          continue
        }
        const strain = st.strain[i]
        if (strain > 1 || shaking[i]) {
          shaking[i] = strain > 1 ? 1 : 0
          place(w, i, 1, shaking[i] * 0.012, time)
        }
        if (slow || strain > 1) {
          scorch[i] = Math.max(scorch[i], st.wear[i] > 0 && strain <= 1 ? st.wear[i] * 0.8 : 0)
          b.state.setXYZW(k, st.wear[i], 0, strain, scorch[i])
          let open = 0
          for (let e = f.start[i]; e < f.start[i + 1]; e++) if (!st.alive[f.next[e]]) open = 1
          b.inner.setW(k, open)
        }
      }
      flush()
    },
  }
}
