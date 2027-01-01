# Keepbreaker

Bring down a sea castle stone by stone with a warship's cannon. A Three.js browser game with live structural collapse.

This is a playable demo with one battle of a minute or two and a free fire mode.

## Play

```sh
npm install
npm run dev
```

| Input | Action |
| --- | --- |
| Click or Space | Fire |
| Right click or E | Fire a bomb |
| A D or arrow keys | Move around the castle |
| W S or mouse wheel | Zoom |
| L | Show the load on every stone |
| R | Restart |
| M | Sound on or off |

Sound starts off. `?play` skips the title and `?auto` lets the scripted captain play.

## What is in it

- The castle is 3,201 separate stones. Weight flows down through them, overloaded stones burst and a tower topples toward the side that was shot away.
- Break the arch and the bridge drops. A tower that falls on the bridge takes it along.
- Powder stores tear open the wall behind them. Enemy guns lob fire at your ship, and you can shoot it out of the air.
- Light is baked in Blender Cycles. A grid of 19,584 probes keeps the light from all six directions, with and without the castle.
- Volumetric fog is raymarched through the sun's shadow map. Occlusion and contact shadows are computed in screen space at half resolution.

## Develop

```sh
npm run check    # types, lint, tests, build
npm run trace    # prints a scripted attack without graphics
npm run build && npm run play    # plays the built game in a browser
npm run shots    # screenshots into shots/
npm run film     # records a scripted attack
```

`AGENTS.md` explains the layout and `docs/notes.md` the reasons behind it. `ASSETS.md` lists sources and licenses.
