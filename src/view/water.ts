import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  LinearFilter,
  Mesh,
  RedFormat,
  ShaderMaterial,
  UnsignedByteType,
  Vector4,
} from 'three'
import type { Matrix4, Texture, Vector3 } from 'three'
import { SEA, ground } from '../sim/site.ts'
import { STACKS } from '../world/land.ts'
import { NOISE } from './light.ts'
import { HAZE } from './sky.ts'
import type { Sky } from './sky.ts'

const RINGS = 16
const SHORE = { x: -220, z: -320, size: 440, n: 440 }

export interface Water {
  mesh: Mesh
  update(time: number, eye: Vector3): void
  splash(x: number, z: number, strength: number): void
}

const WAVES = `
uniform float time;
const int COUNT=6;
vec4 wave(int i){
  float f=float(i);
  float a=2.6+f*1.37+sin(f*3.1)*.5;
  float len=26.*pow(.68,f);
  return vec4(cos(a),sin(a),6.2832/len,len*.008);
}
vec3 swell(vec2 p,out vec2 slope,float fade){
  vec3 o=vec3(0.);slope=vec2(0.);
  for(int i=0;i<COUNT;i++){
    vec4 w=wave(i);
    float ph=dot(w.xy,p)*w.z+time*sqrt(9.81*w.z)+float(i)*1.7;
    float a=w.w*fade;
    o.y+=a*sin(ph);o.xz+=w.xy*a*.8*cos(ph);
    slope+=w.xy*a*w.z*cos(ph);
  }
  return o;
}`

const VERTEX = `
${WAVES}
varying vec3 worldP;
void main(){
  vec4 p=modelMatrix*vec4(position,1.);
  float far=length(p.xz-cameraPosition.xz);
  vec2 s;p.xyz+=swell(p.xz,s,1.-smoothstep(120.,400.,far));
  worldP=p.xyz;
  gl_Position=projectionMatrix*viewMatrix*p;
}`

const FRAGMENT = `
#include <packing>
${WAVES}
${HAZE}
${NOISE}
varying vec3 worldP;
uniform sampler2D reflection,shoreMap;
uniform mat4 mirror;
uniform vec3 sunLight,skyLight;
uniform vec4 shore,rings[${RINGS}],flare;
uniform sampler2D shadowMap;uniform mat4 shadowMatrix;
float lit(vec3 p){vec4 s=shadowMatrix*vec4(p,1.);if(s.x<0.||s.y<0.||s.x>1.||s.y>1.)return 1.;return step(s.z-.002,unpackRGBAToDepth(texture2D(shadowMap,s.xy)));}
vec2 chop(vec2 p,float t){
  vec2 g=vec2(0.);float a=.06,f=.7;
  mat2 r=mat2(.8,.6,-.6,.8);vec2 d=vec2(.9,.44);
  for(int i=0;i<5;i++){
    vec2 q=p*f+d*t*(1.2+float(i)*.4);
    float e=.15;
    float h=soft(q),hx=soft(q+vec2(e,0.)),hz=soft(q+vec2(0.,e));
    g+=vec2(hx-h,hz-h)/e*a;
    p=r*p;d=r*d;f*=2.1;a*=.82;
  }
  return g;
}
void main(){
  vec3 toEye=cameraPosition-worldP;float far=length(toEye);vec3 v=toEye/far;
  vec2 slope;vec3 o=swell(worldP.xz,slope,1.-smoothstep(150.,700.,far));
  float detail=1.-smoothstep(60.,500.,far);
  float calm=.45+.75*smoothstep(.3,.7,soft(worldP.xz*.03+time*.01));
  slope=(slope+chop(worldP.xz,time)*(.35+.65*detail))*calm;
  float foam=0.;
  for(int i=0;i<${RINGS};i++){
    vec4 r=rings[i];float age=time-r.z;
    if(age<0.||age>7.||r.w<=0.)continue;
    vec2 d=worldP.xz-r.xy;float l=length(d)+1e-3;
    float front=l-age*5.-2.;
    float env=exp(-front*front/10.)*exp(-age*.6)*r.w;
    slope+=d/l*cos(front*1.8)*env*.9;
    foam+=r.w*exp(-age*.7)*(1.-smoothstep(1.,4.+age*2.5,l+(cloud(worldP.xz*.8)-.5)*5.));
  }
  vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
  vec4 m=mirror*vec4(worldP,1.);
  vec2 uv=m.xy/m.w;
  vec2 bend=n.xz*vec2(.7,1.6)*.05*clamp(60./far,.25,1.5);
  bend*=smoothstep(0.,.08,min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y)));
  vec3 refl=vec3(0.);
  for(int i=-2;i<=2;i++)refl+=texture2D(reflection,clamp(uv+bend+vec2(0.,float(i)*.004*(1.5-detail)),.002,.998)).rgb*.2;
  float facing=clamp(dot(n,v),0.,1.);
  float fres=.04+.96*pow(1.-facing,4.);
  fres=min(fres,.95);
  float sunlit=lit(worldP);
  float near=texture2D(shoreMap,(worldP.xz-shore.xy)/shore.z).r;
  vec3 deep=vec3(.006,.03,.045),shallow=vec3(.02,.13,.13);
  vec3 body=mix(deep,shallow,near*near*.7)*skyLight*2.*(.6+.4*sunlit);
  body+=vec3(.01,.06,.05)*sunLight*max(o.y+.2,0.)*.35*sunlit*pow(max(dot(-v,normalize(vec3(toSun.x,0.,toSun.z))),0.),3.);
  vec3 c=mix(body,refl,fres);
  vec3 h=normalize(v+toSun);
  float nh=max(dot(n,h),0.);
  float a2=mix(.012,.002,detail);
  float ggx=a2/(3.14159*pow(nh*nh*(a2-1.)+1.,2.));
  c+=sunLight*min(ggx,60.)*.25*fres*4.*sunlit;
  vec3 fl=flare.xyz-worldP;vec3 fh=normalize(v+normalize(fl));
  float fn=max(dot(n,fh),0.);
  c+=vec3(1.,.45,.15)*flare.w*(.02/(3.14159*pow(fn*fn*(.02-1.)+1.,2.))*.6+2./(1.+dot(fl,fl)*.01));
  float lace=cloud(worldP.xz*.9+time*.15)*.6+cloud(worldP.xz*3.1-time*.2)*.4;
  float lap=.5+.5*sin(near*14.-time*1.3+lace*4.);
  foam+=smoothstep(.78,1.05,near+(lace-.5)*.4)*(.3+.45*lap);
  foam=smoothstep(.35,.75,foam*lace*1.6+foam*.25);
  c=mix(c,(skyLight*.5+sunLight*.1*sunlit)*vec3(.95),clamp(foam,0.,1.)*.7);
  c=mix(c,hazeAt(-v),hazeShare(far,worldP.y));
  gl_FragColor=vec4(c,1.);
}`

function disc(): BufferGeometry {
  const rings = 110
  const sides = 160
  const pos: number[] = [0, 0, 0]
  const idx: number[] = []
  for (let r = 1; r <= rings; r++) {
    const d = 14 * (Math.pow(1.048, r) - 1)
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2
      pos.push(Math.cos(a) * d, 0, Math.sin(a) * d)
      const i = 1 + (r - 1) * sides + s
      const j = 1 + (r - 1) * sides + ((s + 1) % sides)
      if (r === 1) idx.push(0, j, i)
      else idx.push(i - sides, j - sides, i, j - sides, j, i)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setIndex(idx)
  return g
}

function shoreMap(): DataTexture {
  const { n, size } = SHORE
  const cell = size / n
  const dist = new Float32Array(n * n).fill(99)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = SHORE.x + (i + 0.5) * cell
      const z = SHORE.z + (j + 0.5) * cell
      let d = 99
      if (x > -30 && x < 70 && z > -40 && z < 60 && ground(x, z) > SEA) d = 0
      for (const s of STACKS) d = Math.min(d, Math.max(0, Math.hypot(s.x - x, s.z - z) - s.r * 1.3))
      dist[j * n + i] = d
    }
  const sweep = (from: number, to: number, dir: number): void => {
    for (let j = from; j !== to; j += dir)
      for (let i = from; i !== to; i += dir) {
        const k = j * n + i
        const a = i - dir
        const b = j - dir
        if (a >= 0 && a < n) dist[k] = Math.min(dist[k], dist[k - dir] + cell)
        if (b >= 0 && b < n) {
          dist[k] = Math.min(dist[k], dist[k - dir * n] + cell)
          if (i > 0) dist[k] = Math.min(dist[k], dist[k - dir * n - 1] + cell * 1.41)
          if (i < n - 1) dist[k] = Math.min(dist[k], dist[k - dir * n + 1] + cell * 1.41)
        }
      }
  }
  sweep(0, n, 1)
  sweep(n - 1, -1, -1)
  const data = new Uint8Array(n * n)
  for (let k = 0; k < data.length; k++) data[k] = Math.round(255 * Math.max(0, 1 - dist[k] / 12))
  const t = new DataTexture(data, n, n, RedFormat, UnsignedByteType)
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  return t
}

export function createWater(sky: Sky, reflection: Texture, mirror: Matrix4, flare: Vector4): Water {
  const rings = Array.from({ length: RINGS }, () => new Vector4(0, 0, -100, 0))
  let next = 0
  const uniforms = {
    time: { value: 0 },
    reflection: { value: reflection },
    mirror: { value: mirror },
    shoreMap: { value: shoreMap() },
    shore: { value: new Vector4(SHORE.x, SHORE.z, SHORE.size, 0) },
    rings: { value: rings },
    sunLight: { value: sky.sunLight },
    skyLight: { value: sky.info.skyIrradiance },
    toSun: { value: sky.toSun },
    horizonMap: { value: sky.horizon },
    flare: { value: flare },
    shadowMap: { value: null as Texture | null },
    shadowMatrix: { value: sky.sun.shadow.matrix },
  }
  const mesh = new Mesh(disc(), new ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT }))
  mesh.position.y = SEA
  mesh.frustumCulled = false
  return {
    mesh,
    update(time, eye) {
      uniforms.time.value = time
      uniforms.shadowMap.value = sky.sun.shadow.map?.texture ?? null
      mesh.position.x = Math.round(eye.x / 4) * 4
      mesh.position.z = Math.round(eye.z / 4) * 4
    },
    splash(x, z, strength) {
      rings[next].set(x, z, uniforms.time.value, 0.4 + strength)
      next = (next + 1) % RINGS
    },
  }
}
