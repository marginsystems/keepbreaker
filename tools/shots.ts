import { mkdirSync } from 'node:fs'
import { advance, call, open, snap } from './browser.ts'

const [list = '1,3,6,9,11,13', out = 'shots', query = '', size = '1280x720'] = process.argv.slice(2)
const [w, h] = size.split('x').map(Number)
mkdirSync(out, { recursive: true })
const { page, errors, close } = await open(`?film${query}`, w, h)
try {
  let now = 0
  for (const item of list.split(',')) {
    if (item.includes(':')) {
      const [eye, at] = item.split(':').map((s) => `[${s.split('/').join(',')}]`)
      await call(page, `k.view(${eye}, ${at})`)
      await snap(page, `${out}/view-${item.replace(/[^0-9a-z-]+/gi, '_')}.jpg`)
      await call(page, 'k.view(null)')
      continue
    }
    const target = Math.round(Number(item) * 30)
    await advance(page, Math.max(1, target - now))
    now = target
    await snap(page, `${out}/t${item.padStart(4, '0')}.jpg`)
    console.log(item, JSON.stringify(await call(page, 'return k.report()')))
  }
  console.log(errors.length, 'errors')
} finally {
  await close()
}
