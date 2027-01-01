import {
  Data3DTexture,
  ShaderChunk,
  LinearFilter,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  Vector3,
  Vector4,
} from 'three'
import type { IUniform, Material, Object3D, Texture, WebGLProgramParametersWithUniforms } from 'three'
import type { Grid } from '../world/land.ts'
import type { Loader } from './load.ts'
import { HAZE } from './sky.ts'
import type { Sky } from './sky.ts'

export interface BakeInfo extends Grid {
  stamp: string
  range: number
  scale: number
  open: number
  stones: number
}

export type Lit = 'atlas' | 'probes' | 'open'

export interface Extra {
  key: string
  head?: string
  color?: string
  swap?: [string, string][]
  vertexHead?: string
  vertex?: string
  bend?: string
  gather?: string
  wet?: string
  gloss?: number
  aboard?: boolean
  uniforms?: Record<string, IUniform>
}

export interface Lighting {
  info: BakeInfo | null
  stones: Float32Array | null
  uniforms: Record<string, IUniform>
  apply(material: MeshStandardMaterial, lit: Lit, extra?: Extra): void
  applyAll(root: Object3D, lit: Lit, extra?: Extra): void
}

export const NOISE = `
float hash2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float soft(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x),mix(hash2(i+vec2(0,1)),hash2(i+vec2(1,1)),f.x),f.y);}
float cloud(vec2 p){return soft(p)*.55+soft(p*2.3+7.)*.3+soft(p*5.1+3.)*.15;}`

const FIELD = `
uniform highp sampler3D heldField,bareField;
uniform vec3 gridOrigin,gridSpacing,gridCounts;
uniform vec4 fieldScale;
vec3 slab(highp sampler3D f,vec3 c,float k){vec3 v=texture(f,vec3((c.x+k*gridCounts.x)/(gridCounts.x*6.),c.yz/gridCounts.yz)).rgb;return v*v;}
vec3 cube(highp sampler3D f,vec3 c,vec3 n){
  vec3 w=n*n;
  return slab(f,c,n.x>0.?0.:1.)*w.x+slab(f,c,n.y>0.?2.:3.)*w.y+slab(f,c,n.z>0.?4.:5.)*w.z;
}
vec3 fieldAt(vec3 p,vec3 n){
  vec3 c=clamp((p-gridOrigin)/gridSpacing,vec3(0.),gridCounts-1.)+.5;
  vec3 v=standing>.99?cube(heldField,c,n):standing<.01?cube(bareField,c,n):mix(cube(bareField,c,n),cube(heldField,c,n),standing);
  return v*fieldScale.x;
}
float openAt(vec3 p,vec3 d){
  vec3 c=clamp((p-gridOrigin)/gridSpacing,vec3(0.),gridCounts-1.)+.5;
  vec3 a=abs(d);
  float k=a.y>max(a.x,a.z)?(d.y>0.?2.:3.):a.x>a.z?(d.x>0.?0.:1.):(d.z>0.?4.:5.);
  vec3 v=standing>.5?slab(heldField,c,k):slab(bareField,c,k);
  return dot(v,vec3(.2126,.7152,.0722))*fieldScale.x;
}`

const OPEN = `uniform vec4 fieldScale;uniform vec3 openSky;
vec3 fieldAt(vec3 p,vec3 n){return openSky*mix(.35,1.,n.y*.5+.5);}
float openAt(vec3 p,vec3 d){return dot(fieldAt(p,d),vec3(.2126,.7152,.0722));}`

const EMBERS = 6

const BOUNCE = `uniform vec4 flare;uniform vec4 embers[${EMBERS}];
vec3 flareBounce(vec3 p,vec3 n){
  vec3 d=flare.xyz-p;float r=dot(d,d);
  vec3 sum=vec3(1.,.5,.22)*flare.w*(.55+.45*dot(n,normalize(d+vec3(0.,2.,0.))))/(1.+r*.012);
  for(int i=0;i<${EMBERS};i++){
    vec4 e=embers[i];
    if(e.w<=0.)continue;
    vec3 q=e.xyz-p;float s=dot(q,q);
    if(s>400.)continue;
    sum+=vec3(1.,.42,.12)*e.w*(.35+.65*max(dot(n,q*inversesqrt(s+1e-4)),0.))*max(1./(1.+s*.12)-.02,0.);
  }
  return sum;
}`

const SUNS = (aboard: boolean): string =>
  ShaderChunk.lights_fragment_begin.replace(
    'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]',
    `if ( ( directionalLightShadow.shadowMapSize.x < 3000. ) != ${aboard} ) directLight.color = vec3( 0. ); else
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]`,
  )

function volume(data: ArrayBuffer, at: number, g: Grid): Data3DTexture {
  const [x, y, z] = g.counts
  const src = new Uint8Array(data, at, x * y * z * 24)
  const out = new Uint8Array(src.length)
  const row = x * 4
  for (let k = 0; k < 6; k++)
    for (let r = 0; r < y * z; r++)
      out.set(src.subarray((k * y * z + r) * row, (k * y * z + r + 1) * row), (r * 6 + k) * row)
  const t = new Data3DTexture(out, x * 6, y, z)
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  return t
}

interface Bake {
  info: BakeInfo
  atlas: Texture
  bare: Texture
  data: ArrayBuffer
  stones: Float32Array
}

async function loadBake(load: Loader, stamp: string): Promise<Bake | null> {
  try {
    const info = await load.json<BakeInfo>('world/light.json')
    if (info.stamp !== stamp) {
      console.warn('The baked light is older than the world. Run tools/bake/build.sh.')
      return null
    }
    const [atlas, bare, data, stones] = await Promise.all([
      load.texture('world/light.webp'),
      load.texture('world/bare.webp'),
      load.bytes('world/probes.bin'),
      load.bytes('world/stones.bin'),
    ])
    const [x, y, z] = info.counts
    if (data.byteLength !== x * y * z * 48) throw Error('probes.bin has the wrong size')
    for (const t of [atlas, bare]) {
      t.colorSpace = SRGBColorSpace
      t.generateMipmaps = false
      t.minFilter = LinearFilter
    }
    return { info, atlas, bare, data, stones: new Float32Array(stones) }
  } catch (e) {
    console.warn(e)
    return null
  }
}

export async function loadLighting(load: Loader, sky: Sky, stamp: string): Promise<Lighting> {
  const bake = await loadBake(load, stamp)
  const info = bake?.info ?? null
  const e = sky.info.skyIrradiance
  const uniforms: Record<string, IUniform> = {
    horizonMap: { value: sky.horizon },
    toSun: { value: sky.toSun },
    fieldScale: { value: new Vector4(info?.scale ?? 1, info?.open ?? 0.4, 1, 1) },
    openSky: { value: new Vector3(e[0], e[1], e[2]).multiplyScalar(1 / Math.PI) },
    standing: { value: 1 },
    flare: { value: new Vector4() },
    embers: { value: Array.from({ length: EMBERS }, () => new Vector4()) },
  }
  if (bake && info) {
    const half = bake.data.byteLength / 2
    Object.assign(uniforms, {
      heldField: { value: volume(bake.data, 0, info) },
      bareField: { value: volume(bake.data, half, info) },
      gridOrigin: { value: new Vector3(...info.origin) },
      gridSpacing: { value: new Vector3(...info.spacing) },
      gridCounts: { value: new Vector3(...info.counts) },
      bareMap: { value: bake.bare },
    })
  }
  const done = new Set<Material>()

  const apply = (m: MeshStandardMaterial, want: Lit, extra?: Extra): void => {
    if (done.has(m)) return
    done.add(m)
    const lit: Lit = info ? want : 'open'
    if (lit === 'atlas' && bake && info) {
      m.lightMap = bake.atlas
      m.lightMapIntensity = Math.PI * info.range
    }
    const source =
      lit === 'atlas'
        ? `vec3 baked=mix(texture2D(bareMap,vLightMapUv).rgb*${(info?.range ?? 1).toFixed(5)},irradiance/PI,standing);`
        : `vec3 baked=fieldAt(worldP+worldN*1.2,worldN);`
    const gather =
      lit === 'open' && !extra?.gather
        ? `iblIrradiance*=fieldScale.w*${extra?.aboard ? '1.6' : '1.15'};vec3 bounce=flareBounce(worldP,worldN);irradiance+=bounce*PI;radiance+=bounce*.5;`
        : `${source}${extra?.gather ?? ''}
           float seen=clamp(dot(baked,vec3(.2126,.7152,.0722))/fieldScale.y,0.,1.);
           vec3 bounce=flareBounce(worldP,worldN);
           irradiance=(baked*fieldScale.w*mix(1.15,1.35,seen)+bounce)*PI;iblIrradiance=vec3(0.);
           ${
             lit === 'open'
               ? ''
               : `vec3 back=reflect(normalize(worldP-cameraPosition),worldN);
           float open=clamp(openAt(worldP+back*2.5,back)/(fieldScale.y*.6),0.,1.);
           radiance*=mix(.15,1.5,open);`
           }
           radiance+=bounce*.6;`
    const field = lit === 'open' ? OPEN : FIELD
    m.customProgramCacheKey = () => `siege|${lit}|${extra?.aboard ? 1 : 0}|${extra?.key ?? ''}`
    m.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
      Object.assign(s.uniforms, uniforms, extra?.uniforms)
      s.vertexShader = s.vertexShader
        .replace(
          '#include <common>',
          `#include <common>\nvarying vec3 worldP;varying vec3 localP;varying vec3 localN;\n${extra?.vertexHead ?? ''}`,
        )
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${extra?.bend ?? ''}`)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>\n${extra?.vertex ?? ''}\nlocalP=transformed;localN=objectNormal;`,
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vec4 wp=vec4(transformed,1.);
          #ifdef USE_INSTANCING
          wp=instanceMatrix*wp;
          #endif
          worldP=(modelMatrix*wp).xyz;`,
        )
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\nvarying vec3 worldP;varying vec3 localP;varying vec3 localN;uniform float standing;\n${HAZE}\n${NOISE}\n${BOUNCE}\n${field}\n${lit === 'atlas' ? 'uniform sampler2D bareMap;' : ''}\n${extra?.head ?? ''}`,
        )
        .replace('#include <color_fragment>', `#include <color_fragment>\n${extra?.color ?? ''}`)
        .replace(
          '#include <lights_physical_fragment>',
          `${extra?.wet ? `float damp=clamp(${extra.wet},0.,1.);diffuseColor.rgb*=mix(1.,.55,damp*(1.-metalnessFactor));roughnessFactor=mix(roughnessFactor,${(extra.gloss ?? 0.16).toFixed(2)},damp);` : ''}
          #include <lights_physical_fragment>`,
        )
        .replace('#include <lights_fragment_begin>', SUNS(extra?.aboard ?? false))
        .replace(
          '#include <lights_fragment_maps>',
          `#include <lights_fragment_maps>\nvec3 worldN=inverseTransformDirection(normal,viewMatrix);\n${gather}`,
        )
        .replace(
          '#include <fog_fragment>',
          `vec3 sight=worldP-cameraPosition;float far=length(sight);
          gl_FragColor.rgb=mix(gl_FragColor.rgb,hazeAt(sight/far),hazeShare(far,worldP.y));`,
        )
      for (const [a, b] of extra?.swap ?? []) s.fragmentShader = s.fragmentShader.replace(a, b)
    }
    m.needsUpdate = true
  }
  return {
    info,
    stones: bake?.stones ?? null,
    uniforms,
    apply,
    applyAll(root, lit, extra) {
      root.traverse((o) => {
        if (!(o instanceof Mesh)) return
        const list = (Array.isArray(o.material) ? o.material : [o.material]) as Material[]
        for (const m of list) if (m instanceof MeshStandardMaterial) apply(m, lit, extra)
      })
    },
  }
}

export const WET = `max(1.-smoothstep(1.,7.,worldP.y+cloud(worldP.xz*.5)*3.),smoothstep(.45,.7,cloud(worldP.xz*.35+worldP.y*.2))*.7)`
