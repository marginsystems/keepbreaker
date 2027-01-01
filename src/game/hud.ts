import type { Hands } from '../input.ts'
import { RULES, stars } from '../sim/battle.ts'
import type { Battle, Outcome } from '../sim/battle.ts'
import { GUN } from '../sim/cannon.ts'
import type { V3 } from '../sim/math.ts'
import type { World } from '../sim/world.ts'

export function find<T extends Element>(selector: string, type: new () => T): T {
  const element = document.querySelector(selector)
  if (!(element instanceof type)) throw Error(`The page has no ${selector}`)
  return element
}

type Screen = 'title' | 'play' | 'end' | 'film'

export interface Sight {
  toScreen(at: V3): [number, number] | null
  hot: V3 | null
}

interface Hud {
  progress(k: number): void
  show(state: Screen): void
  fail(text: string): void
  sound(on: boolean): void
  call(text: string, kind?: 'big' | 'bad'): void
  hint(text: string): void
  end(b: Battle, shots: number): void
  update(w: World, b: Battle | null, hands: Hands, sight: Sight): void
}

const VERDICT: Record<Outcome, string> = {
  fighting: '',
  won: 'The castle has fallen',
  sunk: 'Your ship is sinking',
  spent: 'Out of shot',
}

const el = (tag: string, cls = '', text = ''): HTMLElement => {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = text
  return e
}

function best(score: number): number {
  try {
    const was = Number(localStorage.getItem('keepbreaker.best') ?? 0)
    if (score > was) localStorage.setItem('keepbreaker.best', String(score))
    return Math.max(was, score)
  } catch {
    return score
  }
}

export function createHud(): Hud {
  const $ = (id: string): HTMLElement => find(`#${id}`, HTMLElement)
  const bar = $('progress')
  const mark = $('mark')
  const goals = $('goals')
  const score = $('score')
  const tags = $('tags')
  const calls = $('calls')
  const hint = $('hint')
  const sound = find('#sound', HTMLButtonElement)
  const said = new Map<HTMLElement, string>()
  const say = (e: HTMLElement, t: string): void => {
    if (said.get(e) === t) return
    said.set(e, t)
    e.textContent = t
  }
  const shot = $('shot')
  const bombs = $('bombs')
  const hull = $('hull')
  const pool: HTMLElement[] = []
  const rows: { row: HTMLElement; fill: HTMLElement; pct: HTMLElement }[] = []
  let layout = ''

  const tag = (i: number): HTMLElement => {
    while (pool.length <= i) {
      const t = el('div', 'tag')
      t.append(el('span'))
      tags.append(t)
      pool.push(t)
    }
    return pool[i]
  }

  const arrange = (b: Battle | null): void => {
    const want = b ? 'battle' : 'free'
    if (want === layout) return
    layout = want
    document.body.classList.toggle('battle', !!b)
    goals.replaceChildren()
    rows.length = 0
    for (const name of b ? b.goals.map((g) => g.name) : ['Castle standing']) {
      const row = el('div', 'goal')
      const pct = el('span')
      const fill = el('i')
      row.append(el('span', '', name), pct, fill)
      goals.append(row)
      rows.push({ row, fill, pct })
    }
  }

  const gauge = (i: number, k: number, done: boolean): void => {
    const r = rows[i]
    r.row.classList.toggle('done', done)
    const pct = `${Math.round(k * 100)}%`
    if (said.get(r.pct) === pct) return
    say(r.pct, pct)
    r.fill.style.setProperty('--k', pct)
  }

  return {
    progress: (k) => (bar.style.width = `${Math.round(k * 100)}%`),
    show: (s) => (document.body.dataset.state = s),
    fail(text) {
      document.body.dataset.state = 'loading'
      $('status').textContent = text
    },
    sound(on) {
      sound.textContent = on ? 'Sound on' : 'Sound off'
      sound.setAttribute('aria-pressed', String(on))
    },
    call(text, kind) {
      if (!text) return
      const p = el('p', kind ?? '', text)
      p.addEventListener('animationend', () => p.remove())
      calls.append(p)
      while (calls.childElementCount > 3) calls.firstElementChild?.remove()
    },
    hint(text) {
      say(hint, text)
    },
    end(b, shots) {
      const n = stars(b)
      $('verdict').textContent = VERDICT[b.outcome]
      $('stars').textContent = n ? '★'.repeat(n) + '☆'.repeat(3 - n) : ''
      const fell = b.goals.filter((g) => g.done).length
      const top = b.outcome === 'won' ? `   Best ${best(b.score).toLocaleString('en')}` : ''
      $('result').textContent =
        `Score ${b.score.toLocaleString('en')}${top}\n${fell} of 3 brought down in ${Math.round(b.clock)} s with ${shots} shots. ${b.caught} fireballs shot down.`
      calls.replaceChildren()
      document.body.dataset.state = 'end'
    },
    update(w, b, hands, sight) {
      if (document.body.dataset.state !== 'play') return
      arrange(b)
      mark.style.transform = `translate(${((hands.x + 1) / 2) * innerWidth}px, ${((1 - hands.y) / 2) * innerHeight}px)`
      mark.style.setProperty('--ready', String(1 - w.reload / GUN.reload))
      mark.classList.toggle('ready', w.reload <= 0)
      mark.classList.toggle('hot', !!sight.hot)
      mark.hidden = !hands.inside
      let n = 0
      const place = (at: V3, cls: string, text: string): void => {
        const s = sight.toScreen(at)
        if (!s) return
        const t = tag(n++)
        const c = `tag ${cls}${sight.hot === at ? ' hot' : ''}`
        if (t.className !== c) t.className = c
        t.hidden = false
        t.style.transform = `translate(${s[0]}px, ${s[1]}px)`
        say(t.firstElementChild as HTMLElement, text)
      }
      if (!b) {
        gauge(0, w.structure.standing / w.frame.stones.length, false)
        say(score, '')
      } else {
        b.goals.forEach((g, i) => gauge(i, g.done ? 0 : Math.max(0, (g.left - 0.4) / 0.6), g.done))
        say(score, b.score.toLocaleString('en'))
        say(shot, String(b.shot))
        say(bombs, String(b.bombs))
        say(hull, '◆'.repeat(b.hull) + '◇'.repeat(RULES.hull - b.hull))
        hull.parentElement?.classList.toggle('low', b.hull <= 2)
        if (b.outcome === 'fighting') {
          for (const p of b.posts) {
            if (!p.alive) continue
            const soon = p.kind === 'battery' && b.live && b.clock > RULES.grace - 1.5 && p.wait < 1.5
            const quiet = b.clock > 8 && sight.hot !== p.at && !soon
            place(
              p.at,
              `${p.kind}${soon ? ' soon' : ''}${quiet ? ' quiet' : ''}`,
              p.kind === 'powder' ? 'Powder' : soon ? 'Firing' : 'Gun',
            )
          }
          for (const f of b.balls) if (!f.chased) place(f.p, `ball${b.caught > 1 ? ' quiet' : ''}`, 'Shoot')
        }
      }
      for (let i = n; i < pool.length; i++) pool[i].hidden = true
    },
  }
}
