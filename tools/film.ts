import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { Hook } from '../src/game/debug.ts'
import { advance, grab, open } from './browser.ts'

const [out = 'shots/siege.mp4', limit = '20', size = '1280x720', fps = '30', query = ''] = process.argv.slice(2)
const [w, h] = size.split('x').map(Number)
const parts = join(dirname(out), 'parts')
mkdirSync(parts, { recursive: true })
const silent = join(parts, basename(out))
const wav = `${silent}.wav`
const remix = process.env.REMIX === '1' && existsSync(silent)
const { page, close } = await open(`?film&length=${limit}${query}`, w, h)
const frames = Number(limit) * Number(fps)
const codec = ['-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-pix_fmt', 'yuv420p']
const ff = remix
  ? null
  : spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', fps, '-i', '-', ...codec, silent], {
      stdio: ['pipe', 'inherit', 'inherit'],
    })
try {
  if (!ff) await advance(page, frames, 1 / Number(fps))
  else
    for (let i = 0; i < frames; i++) {
      const r = await advance(page, 1, 1 / Number(fps))
      if (!ff.stdin.write(await grab(page, 0.94))) await once(ff.stdin, 'drain')
      if (i % (Number(fps) * 2) === 0) console.log(r.seconds.toFixed(1), r.standing, r.bodies, r.falls)
    }
  const audio = await page.evaluate((s) => (window.siege as Hook).game.audio(s), Number(limit))
  writeFileSync(wav, Buffer.from(audio, 'base64'))
} finally {
  if (ff) {
    ff.stdin.end()
    await once(ff, 'close')
  }
  await close()
}
const mix = `afade=t=in:d=0.5,afade=t=out:st=${Number(limit) - 1.5}:d=1.5,alimiter=limit=0.8`
const sound = ['-c:v', 'copy', '-af', mix, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-shortest']
const mux = spawnSync(
  'ffmpeg',
  ['-v', 'error', '-y', '-i', silent, '-i', wav, ...sound, '-movflags', '+faststart', out],
  {
    stdio: 'inherit',
  },
)
if (mux.status !== 0) throw Error('ffmpeg could not join sound and picture')
console.log('wrote', out)
