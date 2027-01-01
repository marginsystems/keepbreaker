export interface Hands {
  x: number
  y: number
  inside: boolean
  turn: number
  zoom: number
  point(x: number, y: number): void
  heavy: boolean
  trigger(heavy?: boolean): void
  take(): boolean
  press(code: string): boolean
  release(code: string): void
  clear(): void
}

const KEYS: Readonly<Record<string, readonly ['turn' | 'zoom', number]>> = {
  KeyA: ['turn', -1],
  ArrowLeft: ['turn', -1],
  KeyD: ['turn', 1],
  ArrowRight: ['turn', 1],
  KeyW: ['zoom', 1],
  ArrowUp: ['zoom', 1],
  KeyS: ['zoom', -1],
  ArrowDown: ['zoom', -1],
}

export function createHands(): Hands {
  const held = new Set<string>()
  let pulled = false
  const sum = (): void => {
    hands.turn = hands.zoom = 0
    for (const code of held) {
      const [axis, k] = KEYS[code]
      hands[axis] = Math.max(-1, Math.min(1, hands[axis] + k))
    }
  }
  const hands: Hands = {
    x: 0,
    y: 0,
    inside: false,
    turn: 0,
    zoom: 0,
    point(x, y) {
      hands.x = x
      hands.y = y
      hands.inside = true
    },
    heavy: false,
    trigger(heavy = false) {
      pulled = true
      hands.heavy = heavy
    },
    take() {
      const was = pulled
      pulled = false
      return was
    },
    press(code) {
      if (code === 'Space' || code === 'KeyE') {
        hands.trigger(code === 'KeyE')
        return true
      }
      if (!(code in KEYS)) return false
      held.add(code)
      sum()
      return true
    },
    release(code) {
      held.delete(code)
      sum()
    },
    clear() {
      held.clear()
      pulled = false
      sum()
    },
  }
  return hands
}
