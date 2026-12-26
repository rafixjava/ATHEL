# 🦸 Aethel

A 3D open-world superhero prototype that runs in the browser, set on a procedurally generated 500 × 500 km map. Built with Three.js, React and TypeScript.

## Features
- **Large world:** seeded terrain, quadtree level-of-detail chunk streaming and a floating origin to keep precision far from the start
- **Running and high-speed flight**, including dives
- **Three heroes** you can swap between:
  - **Meridian** (balanced): echoes their recent attacks
  - **Bastion** (tank): pulls, lifts and slams enemies with gravity
  - **Vesper** (fast, fragile): picks one of three possible positions
- **Shared powers:** Slow Time, 5-second Rewind, Phase Shift into the Echo Realm
- Story missions, drone and boss fights, world map, minimap, quick save and load

## Controls (default, rebindable in Settings)
| Action | Key |
|---|---|
| Move | `W` `A` `S` `D` |
| Jump / ascend, descend | `Space`, `C` |
| Sprint, toggle flight | `Left Shift`, `F` |
| Melee, energy blast, dodge | `J`, `E`, `Q` |
| Lock-on | `Tab` |
| Powers | `1` `2` `3` `4` |
| Hero wheel, world map | `R`, `M` |
| Quick save / load | `F5` / `F9` |

## Run locally
```bash
npm install    # or: bun install
npm run dev    # http://localhost:3000
```

## Structure
`src/game/` holds the world, player, combat, powers, AI and mission systems. `src/data/` holds tuning and content, and `src/components/` the HUD and menus.
