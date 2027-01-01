import { MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from 'three'
import type { Texture } from 'three'
import type { Loader } from './load.ts'

export type Surface = 'stone' | 'broken' | 'slate' | 'wood' | 'timber' | 'turf' | 'grit' | 'strata' | 'scan'

export interface Maps {
  map: Texture
  normalMap: Texture
  roughnessMap: Texture
}

export type Surfaces = Record<Surface, Maps>

const NAMES: Surface[] = ['stone', 'broken', 'slate', 'wood', 'timber', 'turf', 'grit', 'strata', 'scan']

export async function loadSurfaces(load: Loader, sharp: number): Promise<Surfaces> {
  const one = async (path: string, color: boolean): Promise<Texture> => {
    const t = await load.texture(path)
    t.wrapS = t.wrapT = RepeatWrapping
    t.anisotropy = sharp
    if (color) t.colorSpace = SRGBColorSpace
    return t
  }
  const sets = await Promise.all(
    NAMES.map(async (n): Promise<Maps> => {
      const [map, normalMap, roughnessMap] = await Promise.all([
        one(`world/surfaces/${n}_color.webp`, true),
        one(`world/surfaces/${n}_normal.webp`, false),
        one(`world/surfaces/${n}_arm.webp`, false),
      ])
      return { map, normalMap, roughnessMap }
    }),
  )
  return Object.fromEntries(NAMES.map((n, i) => [n, sets[i]])) as Surfaces
}

export const standard = (m: Maps, rough = 1): MeshStandardMaterial =>
  new MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap, roughness: rough })
