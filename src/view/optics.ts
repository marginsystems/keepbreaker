import {
  DepthTexture,
  HalfFloatType,
  Matrix4,
  Mesh,
  OrthographicCamera,
  PCFSoftShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import type { Object3D, Texture } from 'three'
import { RESOLVE, SCREEN, createAir } from './air.ts'
import type { Air } from './air.ts'

export interface Lens {
  exposure: number
  fade: number
  flash: number
  time: number
  hurt: number
}

export interface Optics {
  renderer: WebGLRenderer
  reflection: Texture
  depth: Texture
  mirror: Matrix4
  samples: number
  size: Vector2
  air: Air
  resize(width: number, height: number, ratio: number): void
  draw(hidden: Object3D, effects: Scene, lens: Lens): void
}

const GRADE = `
varying vec2 vUv;
uniform sampler2D frame,fx,glow,wide;
uniform float exposure,fade,flash,time,hurt;
${RESOLVE}
vec3 film(vec3 x){
  const mat3 i=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777);
  const mat3 o=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
  x=i*(x/.6);
  x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.4329510)+.238081);
  return clamp(o*x,0.,1.);
}
void main(){
  vec2 p=vUv-.5;
  float r=dot(p,p);
  vec4 fog;vec2 sh;
  gatherAir(vUv,fog,sh);
  vec3 c=texture2D(frame,vUv).rgb;
  float bright=dot(c,vec3(.2126,.7152,.0722));
  c*=mix(1.,sh.x*sh.x,.7)*mix(mix(.6,1.,sh.y),1.,1.-smoothstep(.15,.6,bright));
  c=c*fog.a+fog.rgb;
  vec4 e=texture2D(fx,vUv);
  c=c*(1.-e.a)+e.rgb;
  c+=texture2D(glow,vUv).rgb*.08+texture2D(wide,vUv).rgb*.07;
  c=film(c*exposure*(1.+flash));
  float l=dot(c,vec3(.2126,.7152,.0722));
  c=mix(vec3(l),c,1.15);
  c=clamp(c,0.,1.);
  c=mix(c,c*c*(3.-2.*c),.5);
  c*=mix(vec3(.9,.98,1.1),vec3(1.07,1.,.9),smoothstep(.05,.6,l));
  c*=1.-.55*smoothstep(.08,.55,r);
  c=mix(c,vec3(.5,.03,.01),hurt*smoothstep(.08,.5,r)*.7);
  c*=1.-fade;
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
  float n=fract(sin(dot(gl_FragCoord.xy+fract(time)*91.,vec2(12.9898,78.233)))*43758.5453);
  gl_FragColor.rgb+=(n-.5)/160.;
}`

const GLOW = `
varying vec2 vUv;uniform sampler2D frame,fx;uniform vec2 step;uniform float cut,first;
void main(){
  vec3 c=vec3(0.);float w=0.;
  for(int i=-6;i<=6;i++){float k=exp(-float(i*i)/14.);vec2 q=vUv+step*float(i);vec3 s=texture2D(frame,q).rgb;
  if(first>.5){vec4 e=texture2D(fx,q);s=s*(1.-e.a)+e.rgb;}
  c+=max(min(s,vec3(30.))-cut,0.)*k;w+=k;}
  gl_FragColor=vec4(c/w,1.);
}`

export function createOptics(
  canvas: HTMLCanvasElement,
  scene: Scene,
  camera: PerspectiveCamera,
  level: number,
): Optics {
  const renderer = new WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false, stencil: false })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.info.autoReset = false
  const gl = renderer.getContext() as WebGL2RenderingContext
  const four = [gl.RGBA16F, gl.DEPTH_COMPONENT24].every((f) =>
    Array.from((gl.getInternalformatParameter(gl.RENDERBUFFER, f, gl.SAMPLES) as Int32Array | null) ?? []).includes(4),
  )
  const samples = four ? 4 : 0
  const scale = four ? 1 : 2
  const reflection = new WebGLRenderTarget(1, 1, { samples, type: HalfFloatType })
  reflection.resolveDepthBuffer = false
  const target = new WebGLRenderTarget(1, 1, {
    samples,
    type: HalfFloatType,
    depthTexture: new DepthTexture(1, 1, UnsignedIntType),
  })
  const glowA = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })
  const glowB = glowA.clone()
  const wideA = glowA.clone()
  const wideB = glowA.clone()
  const air = createAir(target.depthTexture as Texture)
  const fx = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })

  const uniforms = {
    frame: { value: target.texture },
    fx: { value: fx.texture },
    glow: { value: glowB.texture },
    wide: { value: wideB.texture },
    fogMap: { value: air.fog },
    shadeMap: { value: air.shade },
    depthMap: { value: target.depthTexture },
    lowTexel: { value: air.texel },
    planes: { value: new Vector2() },
    hurt: { value: 0 },
    exposure: { value: 1 },
    fade: { value: 0 },
    flash: { value: 0 },
    time: { value: 0 },
  }
  const grade = new ShaderMaterial({
    uniforms,
    vertexShader: SCREEN,
    fragmentShader: GRADE,
    depthTest: false,
    depthWrite: false,
  })
  const glowU = {
    frame: { value: target.texture },
    fx: { value: fx.texture },
    step: { value: new Vector2() },
    cut: { value: 0 },
    first: { value: 1 },
  }
  const glow = new ShaderMaterial({
    uniforms: glowU,
    vertexShader: SCREEN,
    fragmentShader: GLOW,
    depthTest: false,
    depthWrite: false,
  })
  const quad = new Mesh<PlaneGeometry, ShaderMaterial>(new PlaneGeometry(2, 2), grade)
  quad.frustumCulled = false
  const post = new Scene()
  post.add(quad)
  const screen = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const pass = (m: ShaderMaterial, to: WebGLRenderTarget | null): void => {
    quad.material = m
    renderer.setRenderTarget(to)
    renderer.render(post, screen)
  }

  const eye = new PerspectiveCamera()
  const mirror = new Matrix4()
  const bias = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
  const dir = new Vector3()
  const clip = [new Plane(new Vector3(0, 1, 0), -level + 0.05)]
  const size = new Vector2()

  return {
    renderer,
    reflection: reflection.texture,
    depth: target.depthTexture as Texture,
    mirror,
    samples,
    size,
    air,
    resize(width, height, ratio) {
      const w = Math.max(1, Math.round(width * ratio))
      const h = Math.max(1, Math.round(height * ratio))
      size.set(w, h)
      renderer.setSize(w, h, false)
      target.setSize(w * scale, h * scale)
      reflection.setSize(w * scale, h * scale)
      fx.setSize(w, h)
      glowA.setSize(Math.ceil(w / 6), Math.ceil(h / 6))
      glowB.setSize(Math.ceil(w / 6), Math.ceil(h / 6))
      wideA.setSize(Math.ceil(w / 20), Math.ceil(h / 20))
      wideB.setSize(Math.ceil(w / 20), Math.ceil(h / 20))
      air.resize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    },
    draw(hidden, effects, lens) {
      renderer.info.reset()
      camera.updateMatrixWorld()
      eye.copy(camera, false)
      eye.position.y = 2 * level - camera.position.y
      camera.getWorldDirection(dir)
      dir.y = -dir.y
      eye.up.setFromMatrixColumn(camera.matrixWorld, 1)
      eye.up.y = -eye.up.y
      eye.lookAt(dir.add(eye.position))
      eye.updateMatrixWorld()
      mirror.multiplyMatrices(bias, eye.projectionMatrix).multiply(eye.matrixWorldInverse)

      renderer.shadowMap.needsUpdate = true
      hidden.visible = false
      renderer.clippingPlanes = clip
      try {
        renderer.setRenderTarget(reflection)
        renderer.render(scene, eye)
      } finally {
        hidden.visible = true
        renderer.clippingPlanes = []
      }
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      renderer.setRenderTarget(fx)
      renderer.setClearColor(0x000000, 0)
      renderer.clear()
      renderer.render(effects, camera)
      renderer.setClearColor(0x000000, 1)

      air.draw(camera, lens.time, pass)

      glowU.frame.value = target.texture
      glowU.step.value.set(1.5 / glowA.width, 0)
      glowU.cut.value = 1.8
      glowU.first.value = 1
      pass(glow, glowA)
      glowU.frame.value = glowA.texture
      glowU.step.value.set(0, 1.5 / glowA.height)
      glowU.cut.value = 0
      glowU.first.value = 0
      pass(glow, glowB)
      glowU.frame.value = glowB.texture
      glowU.step.value.set(1.5 / wideA.width, 0)
      pass(glow, wideA)
      glowU.frame.value = wideA.texture
      glowU.step.value.set(0, 1.5 / wideA.height)
      pass(glow, wideB)

      uniforms.planes.value.set(camera.near, camera.far)
      uniforms.hurt.value = lens.hurt

      uniforms.exposure.value = lens.exposure
      uniforms.fade.value = lens.fade
      uniforms.flash.value = lens.flash
      uniforms.time.value = lens.time
      pass(grade, null)
    },
  }
}
