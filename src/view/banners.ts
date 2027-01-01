import { CanvasTexture, DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import { distance } from '../sim/math.ts'
import { posOf } from '../sim/rubble.ts'
import type { World } from '../sim/world.ts'
import { banners } from '../world/land.ts'
import type { Lighting } from './light.ts'

interface Banners {
  group: Group
  update(w: World, time: number): void
}

function cloth(): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 384
  const g = c.getContext('2d')
  if (!g) throw Error('no canvas')
  g.fillStyle = '#5a1612'
  g.beginPath()
  g.moveTo(0, 0)
  g.lineTo(128, 0)
  g.lineTo(128, 384)
  g.lineTo(64, 330)
  g.lineTo(0, 384)
  g.fill()
  g.strokeStyle = '#9c7c40'
  g.lineWidth = 7
  g.beginPath()
  g.moveTo(12, 0)
  g.lineTo(12, 360)
  g.lineTo(64, 316)
  g.lineTo(116, 360)
  g.lineTo(116, 0)
  g.stroke()
  g.fillStyle = '#9c7c40'
  g.beginPath()
  g.moveTo(64, 90)
  g.lineTo(98, 150)
  g.lineTo(64, 210)
  g.lineTo(30, 150)
  g.fill()
  g.fillRect(58, 60, 12, 200)
  g.fillStyle = '#5a1612'
  g.beginPath()
  g.arc(64, 150, 13, 0, 7)
  g.fill()
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  return t
}

export function createBanners(w: World, light: Lighting): Banners {
  const group = new Group()
  const time = { value: 0 }
  const mat = new MeshStandardMaterial({ map: cloth(), alphaTest: 0.5, side: DoubleSide, roughness: 0.9 })
  light.apply(mat, 'probes', {
    key: 'banner',
    uniforms: { time },
    vertexHead: 'uniform float time;',
    vertex: `float hang=1.-uv.y;float ph=modelMatrix[3].x*.7;
      transformed.z+=hang*(.25+.2*sin(time*3.1+hang*5.+ph)+.08*sin(time*7.+uv.x*4.+hang*9.));
      transformed.x+=hang*hang*.3*sin(time*1.7+ph);`,
  })
  const list = banners().map((b) => {
    const g = new PlaneGeometry(b.w, b.h, 6, 16).translate(0, -b.h / 2, 0)
    const mesh = new Mesh(g, mat)
    mesh.position.set(b.at.x, b.at.y, b.at.z)
    mesh.rotation.y = b.yaw
    mesh.castShadow = true
    group.add(mesh)
    let stone = 0
    let best = Infinity
    w.frame.stones.forEach((s, i) => {
      const d = distance(s.at, b.at)
      if (d < best) {
        best = d
        stone = i
      }
    })
    return { mesh, b, stone }
  })
  return {
    group,
    update(world, t) {
      time.value = t
      for (const { mesh, b, stone } of list) {
        const moved = world.rubble.moved[stone]
        mesh.visible = moved < 2
        const s = world.frame.stones[stone].at
        const p = posOf(world.rubble, stone)
        mesh.position.set(b.at.x + p.x - s.x, b.at.y + p.y - s.y, b.at.z + p.z - s.z)
      }
    },
  }
}
