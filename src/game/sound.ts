export type Cue = 'fire' | 'blast' | 'crack' | 'groan' | 'impact' | 'splash' | 'rumble'

export interface Heard {
  cue: Cue
  strength: number
  at: number
}

export interface Sound {
  on: boolean
  log: Heard[] | null
  clock: number
  toggle(): boolean
  play(cue: Cue, strength?: number): void
  rumble(level: number): void
}

interface Voice {
  type: BiquadFilterType
  from: number
  to: number
  gain: number
  attack: number
  length: number
  thump?: number
  grit?: number
}

const VOICES: Record<Exclude<Cue, 'rumble'>, Voice> = {
  fire: { type: 'lowpass', from: 3000, to: 60, gain: 0.6, attack: 0.003, length: 2.4, thump: 62 },
  blast: { type: 'lowpass', from: 2200, to: 55, gain: 0.5, attack: 0.008, length: 3, thump: 48, grit: 0.5 },
  crack: { type: 'bandpass', from: 1800, to: 200, gain: 0.45, attack: 0.004, length: 1.1, thump: 80, grit: 0.6 },
  groan: { type: 'lowpass', from: 260, to: 45, gain: 1.1, attack: 1.2, length: 3.8, thump: 36, grit: 0.5 },
  impact: { type: 'lowpass', from: 1100, to: 50, gain: 0.9, attack: 0.01, length: 2.6, thump: 44, grit: 0.7 },
  splash: { type: 'bandpass', from: 2600, to: 350, gain: 0.6, attack: 0.05, length: 2 },
}

interface Desk {
  ctx: BaseAudioContext
  out: AudioNode
  brown: AudioBuffer
  white: AudioBuffer
  heard: Map<Cue, Heard>
  rumble: GainNode
  rattle: GainNode
}

function desk(ctx: BaseAudioContext): Desk {
  const out = ctx.createGain()
  out.gain.value = 0.55
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -16
  comp.ratio.value = 6
  out.connect(comp).connect(ctx.destination)
  const make = (brown: boolean): AudioBuffer => {
    const b = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate)
    const d = b.getChannelData(0)
    let last = 0
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1
      last = last * 0.6 + w * 0.4
      d[i] = brown ? last * 1.8 : w
    }
    return b
  }
  const brown = make(true)
  const white = make(false)
  for (const [freq, gain, rate] of [
    [500, 0.1, 0.13],
    [140, 0.18, 0.07],
  ]) {
    const src = ctx.createBufferSource()
    src.buffer = brown
    src.loop = true
    const f = ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = freq
    const g = ctx.createGain()
    g.gain.value = gain
    const lfo = ctx.createOscillator()
    lfo.frequency.value = rate
    const depth = ctx.createGain()
    depth.gain.value = gain * 0.6
    lfo.connect(depth).connect(g.gain)
    src.connect(f).connect(g).connect(out)
    src.start(0, Math.random() * 2)
    lfo.start()
  }
  const bed = (buf: AudioBuffer, type: BiquadFilterType, freq: number): GainNode => {
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.loop = true
    const f = ctx.createBiquadFilter()
    f.type = type
    f.frequency.value = freq
    const g = ctx.createGain()
    g.gain.value = 0
    src.connect(f).connect(g).connect(out)
    src.start(0)
    return g
  }
  return {
    ctx,
    out,
    brown,
    white,
    heard: new Map(),
    rumble: bed(brown, 'lowpass', 160),
    rattle: bed(white, 'bandpass', 700),
  }
}

function burst(d: Desk, buf: AudioBuffer, t: number, v: Voice, k: number, len: number): void {
  const { ctx } = d
  const src = ctx.createBufferSource()
  src.buffer = buf
  src.playbackRate.value = 0.85 + Math.random() * 0.3
  const f = ctx.createBiquadFilter()
  f.type = v.type
  f.frequency.setValueAtTime(v.from, t)
  f.frequency.exponentialRampToValueAtTime(v.to, t + len)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v.gain * k), t + v.attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + len)
  src.connect(f).connect(g).connect(d.out)
  src.start(t, Math.random() * 0.8)
  src.stop(t + len + 0.05)
}

function voice(d: Desk, cue: Cue, strength: number, t: number): void {
  if (cue === 'rumble') {
    d.rumble.gain.setTargetAtTime(strength * 1.6, t, 0.15)
    d.rattle.gain.setTargetAtTime(strength * (0.08 + Math.random() * 0.12), t, 0.05)
    return
  }
  const last = d.heard.get(cue)
  if (strength < 0.05 || (last && t - last.at < 0.12 && strength < last.strength * 1.5)) return
  d.heard.set(cue, { cue, strength, at: t })
  const v = VOICES[cue]
  const k = Math.min(1.5, strength)
  const len = v.length * (0.5 + 0.5 * Math.min(1, k + 0.3))
  burst(d, d.brown, t, v, k, Math.max(len, v.attack + 0.1))
  if (v.grit)
    for (let i = 0; i < 4 + k * 10; i++)
      burst(
        d,
        d.white,
        t + Math.random() * len * 0.7,
        { type: 'bandpass', from: 900 + Math.random() * 2500, to: 300, gain: v.grit * 0.5, attack: 0.003, length: 0.1 },
        k * Math.random(),
        0.05 + Math.random() * 0.15,
      )
  if (v.thump) {
    const o = d.ctx.createOscillator()
    const l = Math.min(1.4, len)
    o.frequency.setValueAtTime(v.thump * 2, t)
    o.frequency.exponentialRampToValueAtTime(v.thump * 0.5, t + l)
    const g = d.ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(v.gain * k, t + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, t + l)
    o.connect(g).connect(d.out)
    o.start(t)
    o.stop(t + l + 0.05)
  }
}

export function createSound(): Sound {
  let ctx: AudioContext | null = null
  let d: Desk | null = null
  const sound: Sound = {
    on: false,
    log: null,
    clock: 0,
    toggle() {
      ctx ??= new AudioContext()
      d ??= desk(ctx)
      sound.on = !sound.on
      void (sound.on ? ctx.resume() : ctx.suspend())
      return sound.on
    },
    rumble(level) {
      sound.play('rumble', level)
    },
    play(cue, strength = 1) {
      sound.log?.push({ cue, strength, at: sound.clock })
      if (d && sound.on) voice(d, cue, strength, d.ctx.currentTime)
    },
  }
  return sound
}

export async function renderSound(log: Heard[], seconds: number): Promise<string> {
  const rate = 44100
  const ctx = new OfflineAudioContext(1, Math.ceil(rate * seconds), rate)
  const d = desk(ctx)
  for (const h of log) if (h.at < seconds) voice(d, h.cue, h.strength, h.at)
  const pcm = (await ctx.startRendering()).getChannelData(0)
  const bytes = new DataView(new ArrayBuffer(44 + pcm.length * 2))
  const text = (o: number, s: string): void => [...s].forEach((c, i) => bytes.setUint8(o + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  bytes.setUint32(4, 36 + pcm.length * 2, true)
  text(8, 'WAVEfmt ')
  bytes.setUint32(16, 16, true)
  bytes.setUint16(20, 1, true)
  bytes.setUint16(22, 1, true)
  bytes.setUint32(24, rate, true)
  bytes.setUint32(28, rate * 2, true)
  bytes.setUint16(32, 2, true)
  bytes.setUint16(34, 16, true)
  text(36, 'data')
  bytes.setUint32(40, pcm.length * 2, true)
  for (let i = 0; i < pcm.length; i++) bytes.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true)
  const u8 = new Uint8Array(bytes.buffer)
  let s = ''
  for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768))
  return btoa(s)
}
