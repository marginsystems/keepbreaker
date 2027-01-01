interface Draw {
  value: number
  seed: number
}

function draw(seed: number): Draw {
  const next = (seed + 0x6d2b79f5) >>> 0
  let mixed = Math.imul(next ^ (next >>> 15), 1 | next)
  mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)
  return { value: ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296, seed: next }
}

export type Dice = (low?: number, high?: number) => number

export function dice(seed: number): Dice {
  let s = seed
  return (low = 0, high = 1) => {
    const d = draw(s)
    s = d.seed
    return low + (high - low) * d.value
  }
}
