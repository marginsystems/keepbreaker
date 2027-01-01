import {
  DataTexture,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  RepeatWrapping,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from 'three'
import type { IUniform, PerspectiveCamera, Texture } from 'three'
import { dice } from '../sim/random.ts'
import type { Sky } from './sky.ts'

export const SCREEN = `varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`

const VIEW = `
#include <packing>
varying vec2 vUv;
uniform sampler2D depthMap;
uniform mat4 unproject,toWorld;
uniform vec3 eye;
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec3 viewAt(vec2 q){float z=texture2D(depthMap,q).x;vec4 v=unproject*vec4(vec3(q,z)*2.-1.,1.);return v.xyz/v.w;}`

const FOG = `${VIEW}
uniform sampler2D drift;
float soft(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return texture2D(drift,(i+f+.5)/64.).r;}
uniform sampler2D shadowMap;
uniform mat4 shadowMatrix;
uniform vec3 toSun,sunLight,skyLight;
uniform vec4 flare;
uniform float time,mist;
float lit(vec3 p){
  vec4 s=shadowMatrix*vec4(p,1.);
  if(s.x<0.||s.y<0.||s.x>1.||s.y>1.||s.z>1.)return 1.;
  return step(s.z-.002,unpackRGBAToDepth(texture2D(shadowMap,s.xy)));
}
float phase(float c,float g){float g2=g*g;return (1.-g2)/(12.566*pow(1.+g2-2.*g*c,1.5));}
float density(vec3 p){
  vec2 w=p.xz*.016+vec2(time*.012,time*.004);
  float n=soft(w)*.6+soft(w*3.1+p.y*.06)*.4;
  float behind=smoothstep(40.,-60.,p.z+p.x*.3);
  float bank=smoothstep(.35,.75,n);
  float low=exp(-max(p.y,0.)/(3.+5.*behind))*(.005+.036*bank)*(.4+1.4*behind);
  float high=exp(-max(p.y,0.)/45.)*.0015*(.4+1.2*n)*(.5+behind);
  return low+high;
}
void main(){
  vec3 v=viewAt(vUv);
  vec3 w=(toWorld*vec4(v,1.)).xyz;
  vec3 d=w-eye;float far=length(d);d/=far;
  float reach=min(far,420.);
  if(d.y>0.)reach=min(reach,max(160.-eye.y,1.)/d.y);
  float j=ign(gl_FragCoord.xy);
  float c=dot(d,toSun);
  float ph=mix(phase(c,.6),phase(c,-.25),.4);
  vec3 sum=vec3(0.);float T=1.;
  const int N=20;
  float prev=0.;
  for(int i=0;i<N;i++){
    float u=(float(i)+j)/float(N);
    float t=reach*(u*u*.75+u*.25);
    float u1=(float(i)+1.)/float(N);
    float next=reach*(u1*u1*.75+u1*.25);
    float ds=next-prev;prev=next;
    vec3 p=eye+d*t;
    float k=density(p)*smoothstep(10.,50.,t)*mist;
    if(k<1e-5)continue;
    vec3 L=sunLight*ph*lit(p)*1.6+skyLight*vec3(.09,.11,.14);
    vec3 f=flare.xyz-p;
    L+=vec3(1.,.45,.15)*flare.w*6./(1.+dot(f,f)*.02);
    float a=exp(-k*ds);
    sum+=T*(1.-a)*L;T*=a;
  }
  gl_FragColor=vec4(sum,T);
}`

const SHADE = `${VIEW}
uniform vec3 sunView;uniform mat4 project;uniform vec2 texel;
void main(){
  float z=texture2D(depthMap,vUv).x;
  if(z>=1.){gl_FragColor=vec4(1.);return;}
  vec3 p=viewAt(vUv);
  vec3 r=viewAt(vUv+vec2(texel.x,0.))-p,l=p-viewAt(vUv-vec2(texel.x,0.));
  vec3 u=viewAt(vUv+vec2(0.,texel.y))-p,b=p-viewAt(vUv-vec2(0.,texel.y));
  vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(u.z)<abs(b.z)?u:b));
  float dist=-p.z;
  float R=clamp(dist*.035,.25,3.);
  float j=ign(gl_FragCoord.xy);
  float occ=0.;
  for(int i=0;i<8;i++){
    float f=(float(i)+.5)/8.;
    float a=f*2.4*6.283+j*6.283;
    vec3 h=vec3(cos(a),sin(a),fract(f*7.3+j)*2.-1.);
    h=normalize(h);if(dot(h,n)<0.)h=-h;
    vec3 s=p+(h*.8+n*.3)*R*(.2+.8*f);
    vec4 c=project*vec4(s,1.);
    vec3 q=viewAt(c.xy/c.w*.5+.5);
    float dz=q.z-s.z;
    occ+=step(.02*R+.01,dz)*(1.-smoothstep(R,R*2.,dz));
  }
  float ao=1.-occ/8.;
  float sh=1.;
  float facing=dot(n,sunView);
  if(facing>0.){
    float len=clamp(dist*.03,.3,2.5);
    for(int i=0;i<8;i++){
      vec3 s=p+n*len*.04+sunView*len*((float(i)+j)/8.);
      vec4 c=project*vec4(s,1.);
      float dz=viewAt(c.xy/c.w*.5+.5).z-s.z;
      if(dz>len*.03&&dz<len*.6){sh=0.;break;}
    }
  }
  gl_FragColor=vec4(ao,sh,0.,1.);
}`

export const RESOLVE = `
uniform sampler2D fogMap,shadeMap,depthMap;uniform vec2 lowTexel,planes;
float lin(vec2 q){float z=texture2D(depthMap,q).x;return planes.x*planes.y/mix(planes.y,planes.x,z);}
void gatherAir(vec2 uv,out vec4 fog,out vec2 shade){
  float z=lin(uv);vec4 f=vec4(0.);vec2 s=vec2(0.);float w=0.;
  for(int i=0;i<6;i++){
    float a=float(i)*1.047+.39;
    vec2 o=vec2(cos(a),sin(a))*lowTexel*(i%2==0?1.3:2.3);
    vec2 q=uv+o;
    float k=1./(1.+abs(lin(q)-z)/z*40.);
    f+=texture2D(fogMap,q)*k;s+=texture2D(shadeMap,q).xy*k;w+=k;
  }
  f+=texture2D(fogMap,uv);s+=texture2D(shadeMap,uv).xy;w+=1.;
  fog=f/w;shade=s/w;
}`

export interface Air {
  fog: Texture
  shade: Texture
  texel: Vector2
  flare: Vector4
  mist: { value: number }
  attach(sky: Sky): void
  resize(w: number, h: number): void
  draw(camera: PerspectiveCamera, time: number, pass: (m: ShaderMaterial, to: WebGLRenderTarget) => void): void
}

function driftMap(): DataTexture {
  const roll = dice(31)
  const t = new DataTexture(
    Uint8Array.from({ length: 64 * 64 * 4 }, () => Math.floor(roll(0, 256))),
    64,
    64,
  )
  t.wrapS = t.wrapT = RepeatWrapping
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  return t
}

export function createAir(depth: Texture): Air {
  const make = (): WebGLRenderTarget => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })
  const fogT = make()
  const shadeT = make()
  const flare = new Vector4()
  const texel = new Vector2()
  const shared: Record<string, IUniform> = {
    depthMap: { value: depth },
    unproject: { value: new Matrix4() },
    project: { value: new Matrix4() },
    toWorld: { value: new Matrix4() },
    eye: { value: new Vector3() },
  }
  const fogU = {
    ...shared,
    shadowMap: { value: null as Texture | null },
    shadowMatrix: { value: new Matrix4() },
    toSun: { value: new Vector3() },
    sunLight: { value: new Vector3() },
    skyLight: { value: new Vector3() },
    flare: { value: flare },
    time: { value: 0 },
    mist: { value: 1 },
    drift: { value: driftMap() },
  }
  const shadeU = { ...shared, sunView: { value: new Vector3() }, texel: { value: new Vector2() } }
  const mat = (uniforms: Record<string, IUniform>, fragmentShader: string): ShaderMaterial =>
    new ShaderMaterial({ uniforms, vertexShader: SCREEN, fragmentShader, depthTest: false, depthWrite: false })
  const fog = mat(fogU, FOG)
  const shade = mat(shadeU, SHADE)
  let sky: Sky | null = null
  return {
    fog: fogT.texture,
    shade: shadeT.texture,
    texel,
    flare,
    mist: fogU.mist,
    attach(s) {
      sky = s
      fogU.toSun.value.copy(s.toSun)
      fogU.sunLight.value.set(s.sunLight.r, s.sunLight.g, s.sunLight.b)
      fogU.skyLight.value.set(...s.info.skyIrradiance)
      fogU.shadowMatrix.value = s.sun.shadow.matrix
    },
    resize(w, h) {
      const lw = Math.ceil(w / 2)
      const lh = Math.ceil(h / 2)
      fogT.setSize(lw, lh)
      shadeT.setSize(lw, lh)
      texel.set(1 / lw, 1 / lh)
      shadeU.texel.value.set(1 / w, 1 / h)
    },
    draw(camera, time, pass) {
      if (!sky?.sun.shadow.map) return
      ;(shared.unproject.value as Matrix4).copy(camera.projectionMatrixInverse)
      ;(shared.project.value as Matrix4).copy(camera.projectionMatrix)
      ;(shared.toWorld.value as Matrix4).copy(camera.matrixWorld)
      ;(shared.eye.value as Vector3).copy(camera.position)
      fogU.shadowMap.value = sky.sun.shadow.map.texture
      fogU.time.value = time
      shadeU.sunView.value.copy(sky.toSun).transformDirection(camera.matrixWorldInverse)
      pass(fog, fogT)
      pass(shade, shadeT)
    },
  }
}
