import {
  BackSide,
  Color,
  DataTexture,
  DataUtils,
  DirectionalLight,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  Mesh,
  PMREMGenerator,
  RGBAFormat,
  RepeatWrapping,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three'
import type { Scene, WebGLRenderer } from 'three'
import { SHIP } from '../sim/site.ts'
import type { Triple } from '../world/land.ts'
import type { Loader } from './load.ts'

export interface SkyInfo {
  range: number
  sun: Triple
  sunColor: Triple
  sunEnergy: number
  skyIrradiance: Triple
  haze: Triple
  horizon: Triple[]
}

export interface Sky {
  info: SkyInfo
  toSun: Vector3
  sun: DirectionalLight
  near: DirectionalLight
  sunLight: Color
  horizon: DataTexture
  dome: Mesh
  follow(at: Vector3): void
}

export const HAZE = `
uniform sampler2D horizonMap;
uniform vec3 toSun;
vec3 hazeAt(vec3 d){
  float u=atan(d.z,d.x)/6.2831853+.5;
  return texture2D(horizonMap,vec2(u,.5)).rgb;
}
float hazeShare(float far,float y){
  float low=exp(-max(y,0.)/70.);
  return 1.-exp(-max(far-110.,0.)*(.0007+.0011*low));
}`

const DOME = `
varying vec3 way;
uniform sampler2D photo;uniform float range;uniform vec3 sunLight;
${HAZE}
void main(){
  vec3 d=normalize(way);
  vec2 uv=vec2(atan(d.z,d.x)/6.2831853+.5,asin(clamp(d.y,-1.,1.))/3.14159265+.5);
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  dx.x-=floor(dx.x+.5);dy.x-=floor(dy.x+.5);
  vec3 c=textureGrad(photo,uv,dx,dy).rgb;
  c=c*c*range;
  float s=max(dot(d,toSun),0.);
  c*=mix(vec3(1.),vec3(.78,.84,.95),smoothstep(.1,.7,d.y));
  float warm=pow(max(dot(normalize(d.xz+1e-5),normalize(toSun.xz))*.5+.5,0.),3.)*(1.-smoothstep(0.,.45,d.y));
  c=mix(c,c*vec3(1.35,1.,.75)+sunLight*.012,warm*.7);
  c+=sunLight*(smoothstep(.99985,.99995,s)*12.+pow(s,900.)*.6+pow(s,60.)*.06+pow(s,8.)*.025);
  c=mix(hazeAt(d),c,smoothstep(-.01,.05,d.y));
  gl_FragColor=vec4(c,1.);
}`

export async function loadSky(load: Loader, renderer: WebGLRenderer, scene: Scene): Promise<Sky> {
  const [info, photo, env] = await Promise.all([
    load.json<SkyInfo>('world/sky.json'),
    load.texture('world/sky.webp'),
    load.hdr('world/sky.hdr'),
  ])
  photo.wrapS = RepeatWrapping
  photo.anisotropy = 4
  env.mapping = EquirectangularReflectionMapping
  const pmrem = new PMREMGenerator(renderer)
  scene.environment = pmrem.fromEquirectangular(env).texture
  pmrem.dispose()
  env.dispose()

  const toSun = new Vector3(...info.sun).normalize()
  const sun = new DirectionalLight(new Color(...info.sunColor), info.sunEnergy)
  sun.castShadow = true
  sun.shadow.mapSize.set(4096, 4096)
  const R = 48
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 220 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.bias = -0.0002
  sun.shadow.normalBias = 0.015
  scene.add(sun, sun.target)
  const near = new DirectionalLight(sun.color, sun.intensity)
  near.castShadow = true
  near.shadow.mapSize.set(2048, 2048)
  Object.assign(near.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 80 })
  near.shadow.camera.updateProjectionMatrix()
  near.shadow.bias = -0.0004
  near.shadow.normalBias = 0.02
  near.target.position.set(SHIP.x, SHIP.deck, SHIP.z)
  near.position.copy(near.target.position).addScaledVector(toSun, 40)
  near.target.updateMatrixWorld()
  scene.add(near, near.target)
  const sunLight = new Color(...info.sunColor).multiplyScalar(info.sunEnergy)

  const data = new Uint16Array(info.horizon.length * 4)
  info.horizon.forEach((c, i) =>
    data.set(
      [...c, 1].map((v) => DataUtils.toHalfFloat(v)),
      i * 4,
    ),
  )
  const horizon = new DataTexture(data, info.horizon.length, 1, RGBAFormat, HalfFloatType)
  horizon.wrapS = RepeatWrapping
  horizon.minFilter = horizon.magFilter = LinearFilter
  horizon.needsUpdate = true

  const dome = new Mesh(
    new SphereGeometry(1500, 48, 24),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: {
        photo: { value: photo },
        range: { value: info.range },
        sunLight: { value: sunLight },
        toSun: { value: toSun },
        horizonMap: { value: horizon },
      },
      vertexShader: `varying vec3 way;void main(){way=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}`,
      fragmentShader: DOME,
    }),
  )
  dome.frustumCulled = false
  dome.renderOrder = 10
  scene.add(dome)

  const right = new Vector3().crossVectors(new Vector3(0, 1, 0), toSun).normalize()
  const up = new Vector3().crossVectors(toSun, right)
  const texel = (2 * R) / 4096
  const c = new Vector3()
  return {
    info,
    toSun,
    sun,
    near,
    sunLight,
    horizon,
    dome,
    follow(at) {
      const a = Math.round(at.dot(right) / texel) * texel
      const b = Math.round(at.dot(up) / texel) * texel
      c.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(toSun, at.dot(toSun))
      sun.target.position.copy(c)
      sun.position.copy(c).addScaledVector(toSun, 120)
      sun.target.updateMatrixWorld()
    },
  }
}
