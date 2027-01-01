import {
  CustomBlending,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  RGBAFormat,
  RepeatWrapping,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
} from 'three'
import type { IUniform, PerspectiveCamera, Texture } from 'three'
import { lerp, smooth } from '../sim/math.ts'
import { dice } from '../sim/random.ts'
import { HAZE } from './sky.ts'
import type { Sky } from './sky.ts'

function noiseTexture(): DataTexture {
  const n = 256
  const roll = dice(9)
  const data = new Uint8Array(n * n * 4)
  const field = (cells: number, f: (u: number, v: number) => number): Float32Array =>
    Float32Array.from({ length: n * n }, (_, k) => f(((k % n) / n) * cells, (Math.floor(k / n) / n) * cells))
  const layer = (cells: number): Float32Array => {
    const g = Float32Array.from({ length: cells * cells }, () => roll())
    const at = (p: number, q: number): number => g[(q % cells) * cells + (p % cells)]
    return field(cells, (u, v) => {
      const i = Math.floor(u)
      const j = Math.floor(v)
      const a = smooth(u - i)
      const b = smooth(v - j)
      return lerp(lerp(at(i, j), at(i + 1, j), a), lerp(at(i, j + 1), at(i + 1, j + 1), a), b)
    })
  }
  const puffs = (cells: number): Float32Array => {
    const pts = Float32Array.from({ length: cells * cells * 2 }, () => roll())
    return field(cells, (u, v) => {
      let best = 9
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const i = Math.floor(u) + di
          const j = Math.floor(v) + dj
          const k = (((j + cells) % cells) * cells + ((i + cells) % cells)) * 2
          best = Math.min(best, Math.hypot(i + pts[k] - u, j + pts[k + 1] - v))
        }
      return 1 - Math.min(1, best)
    })
  }
  const mixOf = (parts: [Float32Array, number][]): Float32Array => {
    const out = new Float32Array(n * n)
    for (const [l, w] of parts) for (let i = 0; i < out.length; i++) out[i] += l[i] * w
    let lo = 9
    let hi = -9
    for (const v of out) {
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
    }
    return out.map((v) => (v - lo) / (hi - lo))
  }
  const a = mixOf([
    [puffs(4), 0.45],
    [puffs(8), 0.25],
    [puffs(16), 0.12],
    [layer(8), 0.2],
    [layer(32), 0.1],
  ])
  const b = mixOf([
    [layer(4), 0.5],
    [layer(8), 0.25],
    [layer(16), 0.15],
    [layer(64), 0.1],
  ])
  const c = mixOf([
    [puffs(6), 0.4],
    [puffs(12), 0.3],
    [layer(24), 0.2],
    [layer(48), 0.1],
  ])
  for (let i = 0; i < n * n; i++) data.set([a[i] * 255, b[i] * 255, c[i] * 255, 255], i * 4)
  const t = new DataTexture(data, n, n, RGBAFormat)
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

const DEPTH = `
uniform sampler2D depthMap;uniform vec2 planes,screen;
float behind(){float z=texture2D(depthMap,gl_FragCoord.xy/screen).x;return planes.x*planes.y/mix(planes.y,planes.x,z);}`

function overlay(uniforms: Record<string, IUniform>, vertexShader: string, fragmentShader: string): ShaderMaterial {
  return new ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: DoubleSide,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
  })
}

function sprites(count: number, names: string[]): { g: InstancedBufferGeometry; data: InstancedBufferAttribute[] } {
  const base = new PlaneGeometry(1, 1)
  const g = new InstancedBufferGeometry()
  g.index = base.index
  g.setAttribute('position', base.getAttribute('position'))
  const data = names.map((n) => {
    const a = new InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(DynamicDrawUsage)
    g.setAttribute(n, a)
    return a
  })
  g.instanceCount = 0
  return { g, data }
}

interface Shared {
  uniforms: Record<string, IUniform>
  glow: Vector4
  sync(camera: PerspectiveCamera, size: Vector2): void
}

export function sharedUniforms(sky: Sky, depth: Texture): Shared {
  const planes = new Vector2()
  const screen = new Vector2()
  const glow = new Vector4(0, 0, 0, 0)
  return {
    glow,
    uniforms: {
      depthMap: { value: depth },
      planes: { value: planes },
      screen: { value: screen },
      grain: { value: noiseTexture() },
      sunLight: { value: sky.sunLight },
      skyLight: { value: new Vector3(...sky.info.skyIrradiance) },
      toSun: { value: sky.toSun },
      horizonMap: { value: sky.horizon },
      glow: { value: glow },
    },
    sync(camera, size) {
      planes.set(camera.near, camera.far)
      screen.copy(size)
    },
  }
}

const VERTEX = `
attribute vec4 aPos,aLook,aTint;
uniform vec3 toSun;
varying vec2 vOff;varying vec4 vLook;varying vec4 vTint;varying vec3 vSun;varying vec3 vWorld;varying float vDeep;varying float vSize;
void main(){
  vec4 c=viewMatrix*vec4(aPos.xyz,1.);
  vOff=position.xy*2.;
  c.xy+=position.xy*aPos.w;
  vLook=aLook;vTint=aTint;vSize=aPos.w;vWorld=aPos.xyz;vDeep=-c.z;
  vSun=(viewMatrix*vec4(toSun,0.)).xyz;
  vLook.x*=smoothstep(1.,6.+aPos.w*.3,-c.z);
  gl_Position=projectionMatrix*c;
}`

const FRAGMENT = `
${HAZE}${DEPTH}
uniform sampler2D grain;uniform vec3 sunLight,skyLight;uniform vec4 glow;
varying vec2 vOff;varying vec4 vLook;varying vec4 vTint;varying vec3 vSun;varying vec3 vWorld;varying float vDeep;varying float vSize;
void main(){
  float r=length(vOff);
  if(r>1.)discard;
  float a=vLook.y*6.283+vLook.z*.6;
  mat2 rot=mat2(cos(a),sin(a),-sin(a),cos(a));
  vec2 uv=rot*vOff*.32+vLook.y*vec2(3.1,7.7)+vec2(0.,vLook.z*.08);
  vec3 t=texture2D(grain,uv).rgb;
  float billow=t.r*.7+t.g*.3;
  float body=1.-r*r;
  float erode=vLook.z*.55;
  float d=smoothstep(.1+erode,.95+erode*.5,body*(.35+billow*1.3));
  float soft=clamp((behind()-vDeep+vSize*.15)/(vSize*.35+.3),0.,1.);
  float alpha=d*vLook.x*soft;
  if(alpha<.003)discard;
  vec2 toward=rot*(normalize(vSun.xy+1e-4)*.07);
  float ahead=texture2D(grain,uv+toward).r;
  vec3 n=normalize(vec3(vOff*.9+(t.gb-.5)*1.2,.55));
  float wrap=clamp(dot(n,vSun)*.6+.45,0.,1.);
  float self=clamp(.75+(t.r-ahead)*3.,.35,1.3);
  vec3 sight=normalize(vWorld-cameraPosition);
  float fwd=pow(max(dot(sight,toSun),0.),6.)*.5;
  vec3 c=vTint.rgb*(skyLight*.3*(.7+.4*vOff.y)+sunLight*(.13*wrap*wrap*1.6*self+fwd*.25*(1.-d*.6)));
  vec3 toGlow=glow.xyz-vWorld;
  c+=vTint.rgb*vec3(1.,.45,.15)*glow.w/(1.+dot(toGlow,toGlow)*.02);
  float heat=vTint.a*smoothstep(.3,1.,t.b*.7+t.r*.6+body*.45-.15)*(.25+body);
  vec3 fire=mix(vec3(.9,.08,.005),mix(vec3(1.,.36,.04),vec3(1.,.75,.35),clamp(heat-1.2,0.,1.)),clamp(heat,0.,1.))*min(heat*1.6,3.2)*2.6;
  float far=length(vWorld-cameraPosition);
  c=mix(c,hazeAt(sight),hazeShare(far,vWorld.y));
  gl_FragColor=vec4(c*alpha*(1.-clamp(heat,0.,.9))+fire*d*soft*vLook.x,alpha*(1.-clamp(heat,0.,1.)*.5));
}`

interface Smoke {
  mesh: Mesh
  g: InstancedBufferGeometry
  data: InstancedBufferAttribute[]
}

export function createSmoke(shared: Shared, count: number): Smoke {
  const { g, data } = sprites(count, ['aPos', 'aLook', 'aTint'])
  const mesh = new Mesh(g, overlay(shared.uniforms, VERTEX, FRAGMENT))
  mesh.frustumCulled = false
  return { mesh, g, data }
}

const SPARK_V = `
attribute vec4 aPos,aVel,aTint;
varying vec2 vOff;varying vec4 vTint;varying float vDeep;
void main(){
  vec4 c=viewMatrix*vec4(aPos.xyz,1.);
  vec3 v=(viewMatrix*vec4(aVel.xyz,0.)).xyz;
  vec2 dir=length(v.xy)>1e-3?normalize(v.xy):vec2(0.,1.);
  float len=aPos.w+length(v.xy)*aVel.w;
  vOff=position.xy*2.;
  c.xy+=dir*position.y*len+vec2(-dir.y,dir.x)*position.x*aPos.w;
  vTint=aTint;vDeep=-c.z;
  gl_Position=projectionMatrix*c;
}`

const SPARK_F = `
${DEPTH}
varying vec2 vOff;varying vec4 vTint;varying float vDeep;
void main(){
  float r=dot(vOff,vOff);
  if(r>1.||behind()<vDeep)discard;
  float k=(1.-r)*(1.-r);
  gl_FragColor=vec4(vTint.rgb*k,k*vTint.a);
}`

export function createSparks(shared: Shared, count: number): Smoke {
  const { g, data } = sprites(count, ['aPos', 'aVel', 'aTint'])
  const mesh = new Mesh(g, overlay(shared.uniforms, SPARK_V, SPARK_F))
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  return { mesh, g, data }
}
