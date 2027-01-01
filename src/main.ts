import { PerspectiveCamera, PointLight, Raycaster, Scene, Vector2, Vector3 } from 'three'
import type { Vector4 } from 'three'
import { expose } from './game/debug.ts'
import type { Game } from './game/debug.ts'
import { createHud, find } from './game/hud.ts'
import type { Sight } from './game/hud.ts'
import { react, trail } from './game/react.ts'
import type { Craft } from './game/react.ts'
import { herald, kindle, smoulder } from './game/skirmish.ts'
import { createSound, renderSound } from './game/sound.ts'
import { createHands } from './input.ts'
import { createClock } from './loop.ts'
import { aimAt, createBattle, fight } from './sim/battle.ts'
import { captain } from './sim/captain.ts'
import { buildCastle } from './sim/castle.ts'
import { gunner } from './sim/gunner.ts'
import { STEP, clamp, distance, ease } from './sim/math.ts'
import type { V3 } from './sim/math.ts'
import { SEA } from './sim/site.ts'
import type { Controls } from './sim/types.ts'
import { createWorld, dispose, pick, prepare, step } from './sim/world.ts'
import { createBanners } from './view/banners.ts'
import { createRig } from './view/camera.ts'
import { loadDeck } from './view/deck.ts'
import { createEffects } from './view/effects.ts'
import { loadLighting } from './view/light.ts'
import { createLoader } from './view/load.ts'
import { createMasonry } from './view/masonry.ts'
import { createOptics } from './view/optics.ts'
import { loadPosts } from './view/posts.ts'
import { loadScenery } from './view/scenery.ts'
import { loadSky } from './view/sky.ts'
import { loadSurfaces, standard } from './view/surfaces.ts'
import { createWater } from './view/water.ts'
import { stamp } from './world/stamp.ts'

const hud = createHud()
const query = new URLSearchParams(location.search)

async function boot(): Promise<void> {
  const canvas = find('#game', HTMLCanvasElement)
  const scene = new Scene()
  const camera = new PerspectiveCamera(50, 1, 0.3, 3000)
  const optics = createOptics(canvas, scene, camera, SEA)
  const sharp = Math.min(16, optics.renderer.capabilities.getMaxAnisotropy())
  const load = createLoader(import.meta.env.BASE_URL, (k) => hud.progress(k))
  const ready = prepare()
  const stones = buildCastle().stones
  const sky = await loadSky(load, optics.renderer, scene)
  const light = await loadLighting(load, sky, stamp(stones, sky.info.sun))
  const surf = await loadSurfaces(load, sharp)
  const [scenery, deck] = await Promise.all([
    loadScenery(load, light, surf, sharp),
    loadDeck(load, light, surf, sharp),
    ready,
  ])
  const first = createWorld(1)
  const opening = createBattle(first, 1)
  const posts = await loadPosts(load, light, surf, sharp, opening.posts)
  const masonry = createMasonry(stones, surf, light)
  const flare = optics.air.flare
  light.uniforms.flare.value = flare
  optics.air.attach(sky)
  const water = createWater(sky, optics.reflection, optics.mirror, flare)
  const lamp = new PointLight(0xff8a3c, 0, 30, 1.8)
  const grit = standard(surf.stone)
  grit.color.setRGB(1.1, 1.05, 1)
  light.apply(grit, 'probes')
  const fx = createEffects(sky, optics.depth, lamp, grit)
  scene.add(scenery.group, masonry.group, deck.group, water.mesh, fx.solid, lamp, posts.group)
  const embers = light.uniforms.embers.value as Vector4[]
  sky.follow(new Vector3(14, 18, 4))

  const rig = createRig(camera)
  const film = query.has('film')
  rig.directed = film && !query.has('still')
  const sound = createSound()
  const hands = createHands()
  const clock = createClock()
  const craft: Craft = { fx, rig, deck, water, sound, fires: [], owed: 0 }
  const plan = query.get('plan') ?? 'tower'
  const length = Number(query.get('length') ?? 0)
  const ray = new Raycaster()
  const ndc = new Vector2()
  const seen = new Vector3()
  let time = 0
  let slow = 1
  let slowFor = 0
  let after = 0
  let queued: Controls | null = null
  let hurt = 0
  let round = 1
  let fighting = !film || query.has('battle')
  let playing = film || query.has('auto') || query.has('play')
  let told = 0

  const game: Game = {
    world: first,
    battle: opening,
    scene,
    camera,
    optics,
    light,
    sky,
    auto: film || query.has('auto'),
    fixed: null,
    exposure: 0.6,
    strain: masonry.showStrain,
    frame,
    audio: (s) => renderSound(sound.log ?? [], s),
  }
  if (!fighting) {
    dispose(first)
    game.world = createWorld(1)
    game.battle = null
  }
  masonry.reset(game.world)
  const flags = createBanners(game.world, light)
  scene.add(flags.group)

  const sight: Sight = {
    hot: null,
    toScreen(at: V3) {
      seen.set(at.x, at.y, at.z).project(camera)
      return seen.z < 1 ? [((seen.x + 1) / 2) * innerWidth, ((1 - seen.y) / 2) * innerHeight] : null
    },
  }

  function controls(): Controls {
    const w = game.world
    const b = game.battle
    if (!playing) return { aim: null, fire: false }
    if (game.auto) return b ? captain(w, b) : gunner(w, plan)
    if (!hands.inside) return { aim: null, fire: false }
    ray.setFromCamera(ndc.set(hands.x, hands.y), camera)
    const { origin, direction } = ray.ray
    const ground = pick(w, origin, direction)
    const lock = b ? aimAt(b, origin, direction, distance(origin, ground)) : null
    sight.hot = lock?.at ?? null
    const aim = lock?.at ?? ground
    if (hands.take() && w.reload < 0.45) queued = { aim, fire: true, heavy: hands.heavy, chase: lock?.chase }
    if (queued && w.reload <= 0) {
      const c = queued
      queued = null
      return c.chase === undefined ? { ...c, aim } : c
    }
    return { aim, fire: false }
  }

  function tick(): void {
    const w = game.world
    const b = game.battle
    const c = controls()
    for (const e of b ? fight(w, b, c) : step(w, c)) {
      react(e, craft, w)
      if (e.type === 'fire' && w.shots === 2) rig.cue('barrage')
      if (e.type === 'topple' && e.mass > 300 && e.dir.y === 0) {
        slowFor = 6
        after = 0
        if (w.falls === 1) rig.cue('fall')
      }
    }
    trail(w, craft, STEP)
    if (!b) {
      if (w.shots === 3) hud.hint('')
      return
    }
    smoulder(b, craft, STEP)
    for (const e of b.events) {
      if (e.type === 'struck') hurt = 1
      if (e.type === 'lob' && told < 1) {
        told = 1
        hud.hint('Incoming fire. Click the fireball to shoot it down.')
      }
      if (e.type === 'caught' && told < 2) {
        told = 2
        hud.hint('')
      }
      hud.call(
        herald(e, craft),
        e.type === 'goal' ? 'big' : e.type === 'struck' || e.type === 'empty' ? 'bad' : undefined,
      )
    }
    if (told === 0 && w.shots > 2) hud.hint('')
    if (told === 1 && b.hull < 4) {
      told = 2
      hud.hint('')
    }
    if (b.over > (b.outcome === 'won' ? 5 : 2.5) && document.body.dataset.state === 'play' && !game.auto)
      hud.end(b, w.shots)
  }

  function frame(dt: number, draw = true): void {
    const w = game.world
    sound.clock += dt
    slowFor -= dt
    hurt = Math.max(0, hurt - dt * 1.5)
    let big = null
    for (const c of w.rubble.chunks) if (!c.gone && c.mass > 150 && (!big || c.mass > big.mass)) big = c
    const falling = slowFor > 0 && slowFor < 4.3 && big && big.p.y > 8
    if (slowFor > 0 && slowFor < 4.3 && !big) after = Math.max(after, 0.001)
    if (after > 0) after += dt
    const hold = falling || (after > 0 && after < 1.2)
    slow += ((hold ? (game.battle ? 0.65 : 0.5) : 1) - slow) * ease(hold ? 4 : 2.5, dt)
    const sim = dt * slow
    time += sim
    const t = playing ? clock.advance(sim, tick) : 1
    rig.follow(big ? big.p : null, 1)
    rig.idle = !playing
    if (!game.auto) {
      rig.orbit = clamp(rig.orbit + hands.turn * dt * 0.5, -0.9, 0.7)
      rig.zoom = clamp(rig.zoom + hands.zoom * dt * 0.8, 0, 1)
    }
    rig.update(dt, time)
    if (game.fixed) {
      camera.position.set(...game.fixed.eye)
      camera.lookAt(...game.fixed.at)
    }
    deck.update(sim, w.aim)
    masonry.update(w, t, time)
    flags.update(w, time)
    posts.update(game.battle, time)
    kindle(embers, game.battle, craft, time)
    light.uniforms.standing.value = clamp((w.structure.standing / stones.length - 0.5) * 2)
    scenery.update(time)
    water.update(time, camera.position)
    fx.update(sim, camera.position)
    flare.set(lamp.position.x, lamp.position.y, lamp.position.z, Math.min(3, lamp.intensity / 150))
    hud.update(w, game.battle, hands, sight)
    if (!draw) return
    camera.updateMatrixWorld()
    fx.sync(camera, optics.size)
    const fade = length ? Math.max(1 - sound.clock / 0.6, (sound.clock - length + 1.2) / 1.2, 0) : 0
    optics.draw(water.mesh, fx.scene, {
      exposure: game.exposure,
      fade: Math.min(1, fade),
      flash: fx.glare() * 0.06,
      time,
      hurt,
    })
  }

  function restart(battle = fighting): void {
    fighting = battle
    dispose(game.world)
    game.world = createWorld(1)
    game.battle = battle ? createBattle(game.world, ++round) : null
    masonry.reset(game.world)
    fx.clear()
    rig.reset()
    craft.fires = []
    slow = 1
    slowFor = 0
    after = 0
    hurt = 0
    told = 0
    queued = null
    sight.hot = null
    hands.clear()
    clock.reset()
  }

  function begin(battle: boolean, fresh: boolean): void {
    if (fresh || battle !== fighting) restart(battle)
    else rig.reset()
    playing = true
    hud.show('play')
    hud.hint(
      battle
        ? 'Click a powder store or the foot of a tower to fire. Right click or E fires a bomb.'
        : 'Unlimited shot. Break one side of a tower and it falls that way.',
    )
    canvas.focus()
  }

  function carryOn(): void {
    const w = game.world
    game.battle = null
    w.steer = null
    w.calibre = 1
    hud.show('play')
    hud.hint('Free fire. R starts a new battle.')
    canvas.focus()
  }

  const resize = (): void => optics.resize(canvas.clientWidth, canvas.clientHeight, Math.min(2, devicePixelRatio))
  window.addEventListener('resize', resize)
  resize()
  expose(game)
  if (film) {
    hud.show('film')
    sound.log = []
    return
  }
  if (playing) begin(fighting, false)
  else hud.show('title')
  const point = (e: PointerEvent): void =>
    hands.point((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2)
  const live = (): boolean => document.body.dataset.state === 'play'
  const toggle = (): void => hud.sound(sound.toggle())
  const strain = (): void => {
    masonry.showStrain.value = 1 - masonry.showStrain.value
  }
  canvas.addEventListener('pointermove', point)
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  canvas.addEventListener('pointerdown', (e) => {
    if (!live()) return
    point(e)
    if (game.auto) {
      game.auto = false
      begin(fighting, true)
      return
    }
    hands.trigger(e.button === 2)
  })
  canvas.addEventListener('wheel', (e) => (rig.zoom = clamp(rig.zoom - e.deltaY * 0.001, 0, 1)), { passive: true })
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyM') toggle()
    if (!live()) return
    if (e.repeat && (e.code === 'Space' || e.code === 'KeyE')) return e.preventDefault()
    if (hands.press(e.code)) e.preventDefault()
    if (e.code === 'KeyR') begin(fighting, true)
    if (e.code === 'KeyL') strain()
  })
  window.addEventListener('keyup', (e) => hands.release(e.code))
  window.addEventListener('blur', () => hands.clear())
  const on = (id: string, act: () => void): void => {
    const button = find(id, HTMLButtonElement)
    button.addEventListener('click', () => {
      button.blur()
      act()
    })
  }
  on('#sound', toggle)
  on('#again', () => begin(fighting, true))
  on('#strain', strain)
  on('#play', () => begin(true, false))
  on('#free', () => begin(false, true))
  on('#retry', () => begin(true, true))
  on('#more', carryOn)
  let last = performance.now()
  document.addEventListener('visibilitychange', () => clock.reset())
  const loop = (now: number): void => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
    last = now
    frame(dt)
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}

boot().catch((e: unknown) => {
  console.error(e)
  hud.fail(`The game could not start. ${e instanceof Error ? e.message : ''}`)
})
