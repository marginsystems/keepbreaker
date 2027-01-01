import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import type { Hook, Report } from '../src/game/debug.ts'
import { call, open } from './browser.ts'

const out = process.argv[2] ?? 'shots/play'
const [width, height] = (process.argv[3] ?? '1600x900').split('x').map(Number)
mkdirSync(out, { recursive: true })
const { page, errors, close } = await open('', width, height)
const report = (): Promise<Report> => call(page, 'return k.report()')
const fps = (ms: number): Promise<number> =>
  page.evaluate(
    (t) =>
      new Promise<number>((done) => {
        let n = 0
        const t0 = performance.now()
        const f = (): void => {
          n++
          if (performance.now() - t0 < t) requestAnimationFrame(f)
          else done((n * 1000) / (performance.now() - t0))
        }
        requestAnimationFrame(f)
      }),
    ms,
  )
const spot = (what: string): Promise<[number, number]> =>
  call(
    page,
    `const g = k.game; const p = ${what}; const v = g.camera.position.clone().set(p.x, p.y, p.z).project(g.camera);
     return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight]`,
  )
const state = <T>(expr: string): Promise<T> => call<T>(page, `const b = k.game.battle; return ${expr}`)
const photo = (name: string): Promise<Buffer> => page.screenshot({ path: `${out}/${name}.jpg`, quality: 85 })
const until = (expr: string, timeout = 30000): Promise<unknown> =>
  page.waitForFunction(`((b) => b && (${expr}))(window.siege.game.battle)`, null, { timeout })

try {
  await page.waitForTimeout(1500)
  await photo('1-title')
  await page.click('#play')
  await page.mouse.move(width / 2, height / 2)
  const idle = await fps(2000)
  const start = await report()
  const [x, y] = await spot('g.battle.posts[0].at')
  await page.mouse.move(x, y)
  await page.waitForTimeout(300)
  await photo('2-start')
  await page.mouse.click(x, y)
  await until('!b.posts[0].alive')
  await page.waitForTimeout(250)
  await photo('3-powder')
  const hit = await report()
  assert.equal(hit.shots, 1)
  assert.ok(hit.standing < start.standing)

  await page.waitForTimeout(1200)
  const [bx, by] = await spot('{ x: 2, y: 17, z: 5 }')
  await page.mouse.click(bx, by, { button: 'right' })
  await until('b.bombs === 1', 5000)

  await until('b.balls.length && b.balls[0].age > 1.5')
  await photo('4-incoming')
  const [fx, fy] = await spot('g.battle.balls[0].p')
  await page.mouse.click(fx, fy)
  await until('b.caught === 1', 5000)

  await call(page, 'k.game.battle.posts.forEach((p) => (p.wait = 0))')
  await until('b.hull < 5')
  await photo('5-struck')

  await page.keyboard.press('KeyL')
  await page.waitForTimeout(300)
  await photo('6-load')
  await page.keyboard.press('KeyL')
  await page.keyboard.press('KeyR')
  await page.waitForTimeout(500)
  const again = await report()
  assert.equal(again.standing, start.standing)
  assert.equal(await state<number>('b.hull'), 5)

  await call(page, 'k.game.auto = true')
  await page.waitForFunction(() => (window.siege as Hook).report().falls > 0, null, { timeout: 90000 })
  await page.waitForTimeout(2500)
  const busy = await fps(3000)
  await photo('7-fall')
  await until('b.outcome !== "fighting"', 120000)
  const end = await report()
  const outcome = await state<string>('b.outcome + " " + b.score + " in " + Math.round(b.clock) + " s"')
  await call(page, 'k.game.auto = false')
  await page.waitForSelector('body[data-state="end"]', { timeout: 20000 })
  await page.waitForTimeout(1200)
  await photo('8-end')
  await page.click('#more')
  await page.mouse.click(width / 2, height / 2)
  await page.waitForTimeout(500)
  assert.ok((await report()).shots > end.shots)
  console.log(JSON.stringify({ idle: Math.round(idle), busy: Math.round(busy), outcome, start, end, errors }))
  assert.ok(outcome.startsWith('won'))
  assert.equal(errors.length, 0)
} catch (e) {
  await photo('failed')
  console.log(errors)
  throw e
} finally {
  await close()
}
