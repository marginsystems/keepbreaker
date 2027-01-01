# Notes

What the code cannot say by itself: reasons, measured numbers and traps.

## World

Metres, tonnes, Y up. The sea is at y = 0, the main tower stands at the origin on rock 12 m high, the bridge runs toward +X and the player's ship lies near (40, 88).

## Masonry (`mason.ts`, `castle.ts`, `bond.ts`)

The castle is 3,201 separate blocks. Each block's local +Z faces outward. `taper` narrows the inner face of ring stones and `wedge` narrows the +Y face of arch stones and roof panels. Bonds come from sampling each face against its neighbours. `part` 0 and 1 are the towers, -1 the bridge, -2 the turret that hangs on the main tower.

## Structure (`support.ts`, `load.ts`, `section.ts`, `structure.ts`)

Standing stones are fixed bodies. After any change, at most ten times a second:

1. Support spreads up from the anchored stones. Sideways and partly overlapping steps use up a reach of 2.6 m. Stones beyond it fall.
2. Weight flows back down the same paths, so all of it reaches the ground.
3. Each tower is cut at every course. The weight above and its centre are compared with the outline of the stones still bearing. Stress follows a rigid section that takes no tension.
4. A stone carries about 3.8 times the mean stress of its course when whole. Overloaded stones wear and burst, which moves their load to the next ones. Blasts weaken the stones around the hole.
5. When the centre of weight nears the edge of what still bears, everything above that course topples toward the damaged side.

The arch holds while every slice of its ring keeps a quarter of its width. Heavy impacts on the span add up and break it. A full analysis takes about 6 ms.

## Falling (`rubble.ts`, `fracture.ts`, `physics.ts`)

Rapier moves the debris. A toppling tower first turns about a hinge under gravity, knocking out masonry in its way, then breaks in two and is handed to physics. Large pieces collide through one hull per precomputed cell of about ten stones. Impacts split them into smaller groups and single stones. Above roughly 700 bodies pieces stay in groups. A step costs about 7 ms at the peak on an M-series Mac. Speeds gained in one step are capped, because overlapping hulls otherwise throw pieces into the air.

## Rocks (`tools/assets/scan.py`, `src/world/stacks.ts`)

One cliff scan is cut into a strip and bent around each rock in tiers, every second copy mirrored. `npm run relief` rasterizes the result into the height field the simulation uses.

## Battle (`battle.ts`, `captain.ts`)

The scripted attacks in `gunner.ts` use the plain world, where two to four good shots fell a tower. A battle makes that last longer: round shot blasts 0.72 of the radius, stones carry 1.8 times the stress, and a powder store blasts 2.5 m. The scripted captain then needs about 14 shots and half a minute. Players get 18 shots and 2 bombs. A careless player who scatters shots over each tower needed 15 or 16.

Each part counts as fallen when 40 percent of its upper stones are left. Posts hang in front of the wall and have their own hit sphere, because a shell aimed at one would otherwise fly past. A shot at a fireball steers toward it and costs nothing. `orders` has to decide one step early, since `step` lowers the reload timer before it fires.

## Light and rendering

Cycles bakes sky and bounced sunlight twice, with 128 samples. With the castle standing it records light on the outer and inner face of every stone and on the rock tops. Without the castle it records the rock tops again.

Both states also fill a grid of 34 x 24 x 24 probes, 2.5 m apart from (-22, 0.8, -22). Every probe keeps six diffuse hemispheres. `probes.bin` holds the standing state and then the fallen one, each as six slabs (+X, -X, +Y, -Y, +Z, -Z) of RGBA8 with `sqrt(light / scale)`. The shader blends the three facing slabs by the squared normal, mixes both states as the castle falls, and reads the field along the reflected ray to dim reflections in enclosed places. Standing stones keep their own baked value and take only the directional variation from the field.

Sunlight and shadows are live. The deck has its own 2048 shadow map over 18 m. It hangs on a second directional light, and each material ignores one of the two by shadow map size. Explosions and fires add a soft local bounce that follows the same strength as their direct light.

`air.ts` works at half resolution. Fog is 20 steps along each view ray, lit through the sun's shadow map, thicker behind the castle so the front stays clear. Eight samples each give occlusion and short contact shadows. The result is blurred along equal depth on the way back to full size.

Wetness is a mask per material. It darkens stone and wood and lowers roughness. The planks on deck have flatter puddles.

Main and mirrored views use full resolution half float targets with 4x MSAA. Smoke, fire and sparks draw in their own pass and fade against scene depth.

## Capture

`?film` stops the clock and exposes `window.siege`. `tools/film.ts` renders the sound offline from the logged events. `?plan=bridge` picks another scripted attack, `?film&battle` films the battle and `?auto` plays the battle live.
