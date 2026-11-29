# Geometric Defense

A neon tower defense game. This branch (`v2`) is a TypeScript / WebGL port of the original
Unity 5 game for Android (2015), which still lives on the `master` branch.

![Gameplay](docs/v2-gameplay.png)

Build towers to keep the enemies away from your base. Circles shoot guided bullets, squares
burn everything around them, triangles fire lasers in three directions. Towers come in three
damage types: antimatter slows enemies down, plasma boosts the towers next to it, and ion
charge stores energy that you release by pressing the tower. Winning a map earns upgrade
points (new towers and damage types) and booster tiles.

## Run it

```bash
npm install
npm run dev        # development server, also reachable from a phone on the same network
npm test           # simulation tests
npm run build      # type-check, then build the static site into dist/
```

It runs on desktop (mouse) and on phones and tablets (touch), in landscape or portrait.
Space toggles play / pause.

## How it is made

| Folder | Content |
| --- | --- |
| `src/sim` | The game rules: grid and A* path finding, enemies, towers, projectiles. No rendering, fixed 60 Hz step, fully unit-tested. |
| `src/meta` | What survives between games (unlocks, upgrade points, booster tiles, settings), behind a small `SaveStore` interface. |
| `src/render` | [PixiJS 8](https://pixijs.com) (WebGL) views: the playfield with a bloom pass, and the bottom bar. |
| `src/ui` | The HTML menus: settings, maps, upgrades, end of game. |
| `src/data` | The four maps and the upgrade list, unchanged from the original. |
| `public/assets` | The original sprites, sounds and font. |
| `deploy` | nginx configuration and the script that deploys to the home k3s cluster. |

The simulation keeps the Unity conventions (a cell is 0.4 world units, Y points up) and
every number — prices, damage, ranges, speeds, wave sizes — comes from the original scripts,
prefabs and scene.

## Differences with the original

The port is meant to be faithful. What changed on purpose:

- Rendering: glows are additive and a bloom pass is applied to the playfield.
- With a mouse, the tower is dropped under the cursor; with a finger it is still dropped one
  cell above, so the finger does not hide it.
- The pause screen fades away while a tower is being dragged.
- The end-of-game panel has a "Play again" button.
- Bugs that are not carried over: enemy life kept growing from one game to the next until the
  app was restarted; after a defeat with enemies still on the map, the next victory was never
  detected; a booster tile turned white for good when an enemy walked on it.

Kept as they were, even if surprising: triangle towers have no cooldown (they fire every time
an enemy enters one of their three trigger zones), and resuming from pause starts the next
wave when one is due.

## Licence

GPL v3, like the original. The Exo font is under the SIL Open Font License.
