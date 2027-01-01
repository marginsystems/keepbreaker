import type { Vector4 } from 'three'
import { RULES, arc } from '../sim/battle.ts'
import type { Battle, BattleEvent } from '../sim/battle.ts'
import { add, along, scale, sub, v3 } from '../sim/math.ts'
import type { V3 } from '../sim/math.ts'
import { DUST, POWDER, SOOT } from '../view/effects.ts'
import type { Effects } from '../view/effects.ts'
import { deckPoint } from '../view/deck.ts'
import type { Craft } from './react.ts'

function fireball(fx: Effects, at: V3, k: number, push: V3): void {
  fx.puff(at, {
    count: Math.round(26 * k),
    spread: 1.6 * k,
    speed: 14 * k,
    size: 4.5 * k,
    life: 1.5,
    alpha: 1,
    heat: 2.8,
    tint: SOOT,
    push,
    drag: 3.5,
    grow: 1.6,
    lift: 6,
  })
  fx.puff(at, {
    count: Math.round(12 * k),
    spread: 2.5 * k,
    speed: 7 * k,
    size: 5 * k,
    life: 5,
    alpha: 0.6,
    heat: 1.2,
    tint: SOOT,
    push: add(scale(push, 0.6), v3(0, 5, 0)),
    drag: 2,
    lift: 2,
    grow: 2.4,
  })
  fx.sparks(at, Math.round(120 * k), 26 * k, push, 0.16)
}

export function herald(e: BattleEvent, c: Craft): string {
  const { fx, rig, sound } = c
  switch (e.type) {
    case 'powder':
      fireball(fx, along(e.at, e.out, 1), 1.6, scale(e.out, 10))
      fx.puff(e.at, {
        count: 16,
        spread: 3,
        speed: 14,
        size: 4,
        life: 4,
        alpha: 0.4,
        tint: DUST,
        push: scale(e.out, 8),
      })
      fx.chips(e.at, 160, 16, 0.2, add(scale(e.out, 12), v3(0, 8, 0)))
      fx.flash(along(e.at, e.out, 4), 2.6)
      rig.shake(0.8)
      sound.play('blast', 1.5)
      sound.play('impact', 1.4)
      return 'Powder store blown'
    case 'silenced':
      fireball(fx, e.at, 0.8, scale(e.out, 6))
      fx.chips(e.at, 60, 10, 0.15, add(scale(e.out, 8), v3(0, 6, 0)))
      sound.play('crack', 1)
      return 'Enemy gun silenced'
    case 'lob':
      fx.puff(e.at, { count: 6, spread: 0.5, speed: 4, size: 2.5, life: 0.4, alpha: 1, heat: 2.4, tint: SOOT })
      fx.puff(e.at, { count: 6, spread: 1, speed: 3, size: 3, life: 3, alpha: 0.4, tint: POWDER, lift: 1 })
      sound.play('fire', 0.35)
      return ''
    case 'caught':
      fx.puff(e.at, { count: 14, spread: 1, speed: 10, size: 3, life: 0.9, alpha: 1, heat: 2.6, tint: SOOT, drag: 4 })
      fx.puff(e.at, { count: 5, spread: 1.5, speed: 4, size: 3, life: 2, alpha: 0.3, tint: SOOT })
      fx.sparks(e.at, 90, 20, v3(), 0.16)
      fx.flash(e.at, 1)
      sound.play('blast', 0.7)
      return 'Shot down'
    case 'struck': {
      const at = deckPoint(e.at.x % 2 > 1 ? 3 : -3, -1, 7)
      fx.puff(at, { count: 8, spread: 0.8, speed: 3, size: 1.1, life: 0.6, alpha: 0.8, heat: 1.8, tint: SOOT, lift: 3 })
      fx.puff(at, { count: 5, spread: 1, speed: 2, size: 1.4, life: 1.6, alpha: 0.3, tint: SOOT, lift: 1.5 })
      fx.sparks(at, 40, 7, v3(0, 5, 0), 0.04)
      fx.flash(at, 0.5)
      rig.shake(1.2)
      sound.play('impact', 1.6)
      sound.play('crack', 1.2)
      return 'Hull hit'
    }
    case 'goal':
      return `${e.name} has fallen. +${RULES.resupply} shot`
    case 'chain':
      return `${e.count} stones brought down`
    case 'empty':
      return 'Out of shot'
    case 'end':
      return ''
  }
}

export function smoulder(b: Battle, c: Craft, dt: number): void {
  const { fx } = c
  for (const f of b.balls) {
    const v = sub(f.p, arc(f, f.age - 0.1))
    fx.puff(f.p, {
      count: 1,
      spread: 0.3,
      speed: 1,
      size: 1.8,
      life: 0.25,
      alpha: 1,
      heat: 2.6,
      tint: SOOT,
      push: scale(v, -2),
      grow: 0.5,
      lift: 0,
    })
    if (Math.random() < dt * 20)
      fx.puff(f.p, { count: 1, spread: 0.3, speed: 0.5, size: 1.1, life: 1.4, alpha: 0.25, tint: SOOT, grow: 1.8 })
    if (Math.random() < dt * 20) fx.sparks(f.p, 2, 4, v3(), 0.12)
  }
  for (const p of b.posts) {
    if (!p.alive || p.kind !== 'battery') continue
    const soon = b.live && b.clock > RULES.grace - 2 && p.wait < 2
    if (Math.random() < dt * (soon ? 24 : 5))
      fx.puff(along(p.at, p.out, 1.8), {
        count: 1,
        spread: 0.3,
        speed: 0.6,
        size: soon ? 1.8 : 1,
        life: 0.6,
        alpha: 0.9,
        heat: 2.2,
        tint: SOOT,
        lift: 3,
        grow: 0.5,
      })
  }
}

export function kindle(embers: Vector4[], b: Battle | null, c: Craft, time: number): void {
  let n = 0
  const put = (at: V3, k: number): void => {
    if (n < embers.length) embers[n++].set(at.x, at.y, at.z, k * (0.85 + 0.15 * Math.sin(time * 11 + n * 3)))
  }
  if (b) {
    for (const f of b.balls.slice(0, 2)) put(f.p, 3)
    for (const f of c.fires.slice(0, 2)) put(f.at, 1.4 * Math.min(1, f.left / 4))
    for (const p of [...b.posts].reverse()) if (p.alive) put(along(p.at, p.out, 1.5), p.kind === 'battery' ? 1.6 : 0.7)
  }
  if (!b) for (const f of c.fires) put(f.at, 1.4 * Math.min(1, f.left / 4))
  while (n < embers.length) embers[n++].w = 0
}
