# Assets

The code is under the MIT license in `LICENSE`. The assets below keep their own licenses.

## Sky, surfaces and models

All from [Poly Haven](https://polyhaven.com), [CC0 1.0](https://polyhaven.com/license). `sh tools/assets/build.sh` fetches and prepares them. It and `tools/bake/build.sh` need [uv](https://docs.astral.sh/uv/). `public/world/assets.json` has the same list with more detail. `public/world/scan.bin` and `src/sim/generated/relief.ts` are derived from the cliff scan.

| File | Source | Authors | Changes |
| --- | --- | --- | --- |
| `public/world/sky.webp`, `sky.hdr` | [table_mountain_2_puresky](https://polyhaven.com/a/table_mountain_2_puresky) | Greg Zaal, Jarod Guest | Sun disc removed, sun moved, exposure and tint adjusted, full 4096 x 2048 kept |
| `public/world/surfaces/grit_*.webp` | [rubble](https://polyhaven.com/a/rubble) | Amal Kumar | Color, normal and ARM maps at 1024 px as WebP |
| `public/world/surfaces/timber_*.webp` | [weathered_planks](https://polyhaven.com/a/weathered_planks) | Dario Barresi, Dimitrios Savva | Color, normal and ARM maps at 2048 px as WebP |
| `public/world/surfaces/turf_*.webp` | [aerial_grass_rock](https://polyhaven.com/a/aerial_grass_rock) | Rob Tuytel | Color, normal and ARM maps at 2048 px as WebP |
| `public/world/surfaces/stone_*.webp` | [rock_08](https://polyhaven.com/a/rock_08) | Rob Tuytel | Color, normal and ARM maps at 2048 px as WebP |
| `public/world/surfaces/broken_*.webp` | [rock_boulder_cracked](https://polyhaven.com/a/rock_boulder_cracked) | Dario Barresi, Dimitrios Savva | Color, normal and ARM maps at 1024 px as WebP |
| `public/world/surfaces/slate_*.webp` | [roof_slates_03](https://polyhaven.com/a/roof_slates_03) | Rob Tuytel | Color, normal and ARM maps at 2048 px as WebP |
| `public/world/surfaces/wood_*.webp` | [rough_wood](https://polyhaven.com/a/rough_wood) | Rob Tuytel | Color, normal and ARM maps at 1024 px as WebP |
| `public/world/surfaces/strata_*.webp` | [cliff_side](https://polyhaven.com/a/cliff_side) | James Ray Cock, Jenelle van Heerden, Dario Barresi | Color, normal and ARM maps at 2048 px as WebP |
| `public/world/surfaces/scan_*.webp` | [namaqualand_cliff_02](https://polyhaven.com/a/namaqualand_cliff_02) | Dario Barresi, Rico Cilliers | Color, normal and ARM maps at 2048 px as WebP |
| `public/world/models/face.glb` | [rock_face_01](https://polyhaven.com/a/rock_face_01) | Dario Barresi | 20,174 to 6,051 triangles, WebP textures, meshopt compression |
| `public/world/models/crag.glb` | [rock_face_02](https://polyhaven.com/a/rock_face_02) | Dario Barresi, Rico Cilliers | 29,566 to 5,912 triangles, WebP textures, meshopt compression |
| `public/world/models/barrel.glb` | [wine_barrel_01](https://polyhaven.com/a/wine_barrel_01) | James Ray Cock | 10,820 to 4,362 triangles, WebP textures, meshopt compression |
| `public/world/models/ship.glb` | [dutch_ship_medium](https://polyhaven.com/a/dutch_ship_medium) | James Ray Cock, Rico Cilliers, Nicolò Zubbini | WebP textures, meshopt compression |
| `public/world/models/cannon.glb` | [cannon_01](https://polyhaven.com/a/cannon_01) | Yann Kervran, James Ray Cock | 41,444 to 39,140 triangles, WebP textures, meshopt compression |
| `public/world/models/warship.glb` | [dutch_ship_large_01](https://polyhaven.com/a/dutch_ship_large_01) | James Ray Cock, Rico Cilliers, Nicolò Zubbini | WebP textures, meshopt compression |

`public/world/light.webp`, `bare.webp`, `probes.bin` and `stones.bin` were baked for this game with `tools/bake/build.sh`. Sound is synthesized in the browser.

## Code

The light probes, the offscreen targets and the mirrored water view follow the [Three.js rendering kit](https://github.com/marginsystems/threejs-game-rendering), MIT, Copyright (c) 2026 Margin Systems. The project setup comes from its strict TypeScript starter. The game uses [three.js](https://threejs.org) (MIT) and [Rapier](https://rapier.rs) (Apache 2.0).
