# Geometric Defense

A neon tower defense game. This branch (`v2`) is a TypeScript / WebGL port of the original
Unity 5 game for Android (2015), which still lives on the `master` branch.

![Gameplay](docs/v2-gameplay.png)

Build towers to keep the enemies away from your base, and make them work together.

- **Three shapes.** Circles shoot guided bullets, squares burn everything around them,
  triangles turn to their target and fire three lasers that go through everything.
- **Three damage types.** Antimatter slows, plasma hits harder, ion charge stores energy that
  you release by holding the tower.
- **Towers that touch share their powers.** Next to plasma: more damage. Next to antimatter:
  hits slow too. Next to ion: damage also fills the ion tower. A tower touching both other
  shapes gets the trinity bonus. Links are drawn between the towers.
- **Five enemies and two giants.** Sprinting triangles, healing squares, shielded circles,
  splitting diamonds, heavy hexagons that cannot be slowed, and a giant at waves 5 and 10.
- **Ten waves** that come by themselves; calling the next one early pays a bonus.
- **Eight maps** of growing difficulty, three stars to earn on each, upgrade points to unlock
  towers, damage types and perks.

## Run it

```bash
npm install
npm run dev        # development server, also reachable from a phone on the same network
npm test           # simulation tests
npm run build      # type-check, then build the static site into dist/
```

It runs on desktop (mouse) and on phones and tablets (touch), in landscape or portrait.
Keys: 1 2 3 pick a tower, Q changes the damage type, N calls the next wave, F changes the
speed, U upgrades the selected tower, Space pauses.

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

The simulation keeps the Unity conventions (a cell is 0.4 world units, Y points up). The
music is generated in the browser (`src/music.ts`), there is no audio file for it.

## Balance

`tests/balance.bot.test.ts` holds a crude automatic player with four profiles (beginner with
circles only, mid, expert, rusher). It prints how each fares on every map:

```bash
BALANCE=1 BALANCE_OUT=/tmp/balance.txt npx vitest run tests/balance.bot.test.ts && cat /tmp/balance.txt
```

The per-map difficulty in `src/data/maps/map_list.json` multiplies enemy life. It was set so
that the beginner profile wins the first three maps, and the expert profile starts losing
lives on the last three.

## From the original to this version

The first web version was a faithful port of the Unity game: same rules, prices, maps,
sprites and sounds. It was then reworked: tower links and trinity, aiming triangles with a
real rate of fire, diamonds, hexagons and giants, ten composed waves with a countdown and an
early-call bonus, four new maps and per-map difficulty, stars and scores, two perks, tap to
build, route preview, particles, generated music, a guide, and a rebalance measured with the
automatic player. The sprites, sounds, font and overall look are the original ones.

## Licence

GPL v3, like the original. The Exo font is under the SIL Open Font License.
