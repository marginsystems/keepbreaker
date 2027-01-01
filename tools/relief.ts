import { readFileSync, writeFileSync } from 'node:fs'
import { buildStacks, rasterize, readScan } from '../src/world/stacks.ts'

const file = readFileSync('public/world/scan.bin')
const stacks = buildStacks(readScan(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)))
const h = rasterize([stacks.walls, stacks.cores])
const out = Buffer.alloc(h.length * 2)
h.forEach((y, i) => out.writeUInt16LE(Math.round((Math.max(-20, Math.min(100, y)) + 20) * 500), i * 2))
writeFileSync('src/sim/generated/relief.ts', `export const RELIEF = '${out.toString('base64')}'\n`)
console.log('relief written, highest', Math.max(...h).toFixed(1))
