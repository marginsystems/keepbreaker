import { add, along, clamp, distance, scale, v3 } from '../sim/math.ts'
import type { V3 } from '../sim/math.ts'
import { toWorld } from '../sim/rubble.ts'
import type { SimEvent } from '../sim/types.ts'
import type { World } from '../sim/world.ts'
import type { Rig } from '../view/camera.ts'
import type { Deck } from '../view/deck.ts'
import { DUST, POWDER, SOOT, SPRAY } from '../view/effects.ts'
import type { Effects } from '../view/effects.ts'
import type { Water } from '../view/water.ts'
import { FLEET } from '../world/land.ts'
import type { Sound } from './sound.ts'

interface Fire {
  at: V3
  left: number
  stone: number
}

export interface Craft {
  fx: Effects
  rig: Rig
  deck: Deck
  water: Water
  sound: Sound
  fires: Fire[]
  owed: number
}

function spray(c: Craft, at: V3, k: number): void {
  const s = Math.min(k, 2)
  c.fx.puff(at, {
    count: Math.round(3 + s * 10),
    spread: 0.4 + s * 1.8,
    speed: 1 + s * 1.8,
    size: 0.9 + s * 1.7,
    life: 1.3 + s * 0.9,
    alpha: 0.5,
    tint: SPRAY,
    push: v3(0, 7 + s * 11, 0),
    drag: 0.4,
    lift: -11,
    grow: 1.6,
    flat: 0.15,
  })
  if (s > 0.4)
    c.fx.puff(at, {
      count: Math.round(1 + s * 3),
      spread: 1 + s * 3,
      speed: 3 + s * 3,
      size: 2 + s * 3.5,
      life: 2.2 + s,
      alpha: 0.18,
      tint: SPRAY,
      push: v3(0, 1, 0),
      drag: 1.8,
      lift: 0.1,
      flat: 0.05,
    })
  if (s > 0.3) c.water.splash(at.x, at.z, s)
}

function anchorNear(w: World, at: V3): number {
  let best = -1
  let d = 5
  w.frame.stones.forEach((s, i) => {
    if (!w.structure.alive[i] || s.at.y > at.y) return
    const k = distance(s.at, at)
    if (k < d) {
      d = k
      best = i
    }
  })
  return best
}

export function react(e: SimEvent, c: Craft, w: World): void {
  const { fx, rig, sound } = c
  switch (e.type) {
    case 'fire': {
      const m = c.deck.muzzle
      c.deck.kick()
      fx.puff(along(m, e.dir, 0.6), {
        count: 8,
        spread: 0.1,
        speed: 1.5,
        size: 0.6,
        life: 0.22,
        alpha: 0.9,
        heat: 1.3,
        tint: SOOT,
        push: scale(e.dir, 16),
        drag: 6,
        grow: 1.2,
      })
      fx.puff(along(m, e.dir, 2), {
        count: 12,
        spread: 0.4,
        speed: 1.5,
        size: 1,
        life: 2.2,
        alpha: 0.28,
        tint: POWDER,
        push: add(scale(e.dir, 10), v3(3, -0.5, 0)),
        drag: 2.5,
        lift: 0.3,
        grow: 2.2,
      })
      fx.sparks(m, 24, 4, scale(e.dir, 20), 0.04)
      fx.flash(along(m, e.dir, 1), 0.4)
      rig.shake(0.5)
      sound.play('fire')
      break
    }
    case 'blast': {
      const out = e.normal
      const at = along(e.at, out, 0.8)
      fx.puff(at, {
        count: 30,
        spread: 1.3,
        speed: 15,
        size: 4.2,
        life: 1.2,
        alpha: 1,
        heat: 2.4,
        tint: SOOT,
        push: scale(out, 9),
        drag: 4,
        grow: 1.5,
        lift: 5,
      })
      fx.puff(at, {
        count: 14,
        spread: 2,
        speed: 8,
        size: 4.5,
        life: 4,
        alpha: 0.6,
        heat: 1.1,
        tint: SOOT,
        push: add(scale(out, 6), v3(0, 3, 0)),
        drag: 2.2,
        lift: 1.4,
        grow: 2.2,
      })
      fx.puff(at, {
        count: 14,
        spread: 2.2,
        speed: 13,
        size: 3,
        life: 3.5,
        alpha: 0.35,
        tint: DUST,
        push: scale(out, 7),
        drag: 2.4,
        lift: -0.6,
        grow: 2.2,
      })
      fx.sparks(at, 110, 24, scale(out, 10), 0.14)
      fx.chips(at, 140, 11, 0.17, add(scale(out, 9), v3(0, 5, 0)))
      fx.flash(along(e.at, out, 3), 1.4)
      rig.shake(0.4)
      sound.play('blast')
      const stone = anchorNear(w, e.at)
      if (stone >= 0 && c.fires.length < 3) c.fires.push({ at: along(e.at, out, -0.5), left: 6, stone })
      break
    }
    case 'miss':
      if (e.water) {
        spray(c, e.at, 1)
        sound.play('splash', 0.8)
      } else {
        fx.puff(e.at, { count: 14, spread: 1.5, speed: 6, size: 3, life: 3, tint: DUST, heat: 0.6, push: v3(0, 4, 0) })
        fx.chips(e.at, 40, 10, 0.14, v3(0, 6, 0))
        fx.flash(e.at, 0.6)
        sound.play('blast', 0.6)
      }
      break
    case 'crack':
      fx.puff(e.at, {
        count: Math.round(1 + e.strength * 10),
        spread: 0.6 + e.strength * 4,
        speed: 2 + e.strength * 3,
        size: 1.5 + e.strength * 3,
        life: 3 + e.strength * 2,
        alpha: 0.4,
        lift: -0.3,
      })
      fx.chips(e.at, Math.round(4 + e.strength * 30), 3 + e.strength * 3, 0.1)
      if (e.strength > 0.5) rig.shake(0.25)
      sound.play('crack', e.strength)
      break
    case 'topple':
      sound.play('groan', clamp(e.mass / 800, 0.5, 1.3))
      rig.shake(0.3)
      break
    case 'impact': {
      const energy = e.mass * e.strength
      const k = clamp(Math.cbrt(energy) / 12, 0.08, 2.5)
      if (c.owed > (k < 0.5 ? 5 : 14)) break
      c.owed += 1 + k * 2
      fx.puff(e.at, {
        count: Math.round(1 + k * 10),
        spread: 0.5 + k * 4,
        speed: 2 + k * 7,
        size: 1.5 + k * 4.5,
        life: 2.5 + k * 2.5,
        alpha: 0.3 + k * 0.07,
        flat: 0.4,
        push: v3(0, 1 + k * 2, 0),
        grow: 2.2,
        lift: 0.4,
      })
      fx.chips(e.at, Math.round(2 + k * 50), 3 + k * 6, 0.1 + k * 0.08, v3(0, 3 + k * 3, 0))
      if (k > 0.6) rig.shake(k * 0.4)
      sound.play('impact', k)
      break
    }
    case 'splash':
      if (c.owed > (e.strength < 0.6 ? 5 : 14)) break
      c.owed += 1 + e.strength * 2
      spray(c, e.at, e.strength)
      sound.play('splash', e.strength)
      break
  }
}

export function trail(w: World, c: Craft, dt: number): void {
  c.owed = Math.max(0, c.owed - dt * 30)
  if (w.tick % 6 === 0) {
    let moving = 0
    for (const ch of w.rubble.chunks)
      if (!ch.wet && !ch.gone)
        moving += ch.mass * Math.min(15, Math.hypot(ch.v.x, ch.v.y, ch.v.z)) * (ch.hinge ? 0.3 : 1)
    c.sound.rumble(clamp(moving / 6000))
  }
  const { fx } = c
  w.shells.slice(0, 4).forEach((s, i) => {
    fx.shell(i, s.p)
    if (s.age > 0.08)
      for (let k = 0; k < 3; k++)
        fx.puff(along(s.p, s.v, (-dt * k) / 3), {
          count: 1,
          spread: 0.05,
          speed: 0.3,
          size: 0.5,
          life: 1.1,
          alpha: 0.22,
          tint: POWDER,
          heat: 0.6,
          grow: 2,
          lift: 0.2,
        })
  })
  fx.shell(Math.min(4, w.shells.length), null)

  let budget = 4
  for (const ch of w.rubble.chunks) {
    if (budget <= 0) break
    if (ch.gone || ch.wet) continue
    const speed = Math.hypot(ch.v.x, ch.v.y, ch.v.z)
    if (ch.hinge) {
      for (let k = 0; k < 3; k++) {
        const s = w.frame.stones[ch.stones[Math.floor(Math.random() * ch.stones.length)]]
        if (s.at.y > ch.hinge.pivot.y + 3) continue
        const at = toWorld(ch, s.at)
        fx.puff(at, { count: 1, spread: 0.5, speed: 2.5, size: 2.4, life: 4, alpha: 0.4, lift: -0.5 })
        fx.chips(at, 2, 2, 0.1)
      }
      continue
    }
    if (ch.stones.length > 10 && speed > 3) {
      const n = ch.stones.length > 100 ? (Math.random() < 0.7 ? 1 : 0) : Math.random() < 0.06 ? 1 : 0
      for (let k = 0; k < n; k++) {
        const s = w.frame.stones[ch.stones[Math.floor(Math.random() * ch.stones.length)]]
        fx.puff(toWorld(ch, s.at), {
          count: 1,
          spread: 1,
          speed: 1.5,
          size: 3 + Math.min(4, ch.radius * 0.3),
          life: 3,
          alpha: 0.25,
          push: scale(ch.v, 0.4),
          lift: 0,
        })
        budget--
      }
    } else if (speed > 9 && ch.age < 2.5 && Math.random() < 0.006) {
      fx.puff(ch.p, { count: 1, spread: 0.2, speed: 0.5, size: 1.1, life: 1.6, alpha: 0.3, lift: 0 })
      budget--
    }
  }
  const st = w.structure
  if (st.stressed.length && Math.random() < 0.5) {
    const s = w.frame.stones[st.stressed[Math.floor(Math.random() * st.stressed.length)]]
    fx.puff(s.at, { count: 1, spread: 0.6, speed: 1.5, size: 1.4, life: 2.5, alpha: 0.45, lift: -0.8 })
    fx.chips(s.at, 1, 1.5, 0.08)
  }
  if (w.seconds > 0.5 && (w.seconds < 7 ? Math.random() < dt * 2.2 : Math.random() < dt * 0.5)) {
    const ship = FLEET[Math.random() < 0.6 ? 0 : 1]
    const off = (Math.random() - 0.5) * 16
    const keel = v3(Math.cos(ship.yaw), 0, -Math.sin(ship.yaw))
    const to = v3(14 - ship.at.x, 0, 4 - ship.at.z)
    const l = Math.hypot(to.x, to.z)
    const dir = v3(to.x / l, 0.05, to.z / l)
    const at = add(add(ship.at, scale(keel, off)), add(scale(dir, 5), v3(0, 3, 0)))
    fx.puff(at, {
      count: 4,
      spread: 0.4,
      speed: 3,
      size: 2.2,
      life: 0.3,
      alpha: 1,
      heat: 2.2,
      tint: SOOT,
      push: scale(dir, 12),
      drag: 5,
    })
    fx.puff(at, {
      count: 5,
      spread: 0.8,
      speed: 2,
      size: 3,
      life: 4,
      alpha: 0.4,
      tint: POWDER,
      push: scale(dir, 9),
      drag: 1.8,
      lift: 0.5,
      grow: 2.5,
    })
  }
  for (const f of c.fires) {
    f.left -= dt
    const k = Math.min(1, f.left / 4)
    if (Math.random() < dt * 14)
      fx.puff(f.at, {
        count: 1,
        spread: 0.8,
        speed: 0.8,
        size: 1.6 * k + 0.4,
        life: 0.8,
        alpha: 0.8,
        heat: 1.8,
        tint: SOOT,
        lift: 4,
        grow: 0.6,
      })
    if (Math.random() < dt * 5)
      fx.puff(add(f.at, v3(0, 1.5, 0)), {
        count: 1,
        spread: 0.8,
        speed: 0.6,
        size: 2.5,
        life: 5,
        alpha: 0.25 * k,
        tint: SOOT,
        lift: 1.6,
        grow: 3,
        push: v3(0, 2, 0),
      })
  }
  c.fires = c.fires.filter((f) => f.left > 0 && st.alive[f.stone])
}
