// A crude automatic player, used to tune the campaign's difficulty. It is not
// part of the normal test run:
//   BALANCE=1 BALANCE_OUT=/tmp/balance.txt npx vitest run tests/balance.bot.test.ts
import { writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { mapData } from '../src/data/maps';
import { LAB, applyLab } from '../src/meta/lab';
import { Game, STEP } from '../src/sim/game';
import { defaultPerks, defaultRules } from '../src/sim/rules';
import type { Cell, DamageType, Enemy, TowerType } from '../src/sim/types';
import { EVOLUTIONS } from '../src/sim/values';
import { MISSIONS, type Mission, storyUnlocks } from '../src/story/campaign';
import { seeded } from './helpers';

/** Lab nodes a player who earns about 15 shards per mission would own by then, bought in this order. */
const BUY_ORDER = [
  'funding', 'circle-range', 'bastion', 'circle-damage', 'square-range', 'deep-cold', 'triangle-range', 'square-damage',
  'coupling', 'triangle-damage', 'circle-evolve', 'quick-reset', 'square-evolve', 'salvage', 'triangle-evolve', 'capacitors', 'amplifier',
];

function ownedBy(mission: Mission, shardsPerMission: number): Set<string> {
  let shards = (mission.index - 1) * shardsPerMission;
  const owned = new Set<string>();
  if (mission.index <= 3) return owned; // the Lab opens after mission 3
  for (const id of BUY_ORDER) {
    const node = LAB.find((n) => n.id === id)!;
    if (node.afterMission && mission.index <= node.afterMission) continue;
    if (node.needs && !owned.has(node.needs)) continue;
    if (node.cost > shards) break;
    shards -= node.cost;
    owned.add(id);
  }
  return owned;
}

/** Cells a wisp flies over, from each spawner straight to the base. */
function flightCells(game: Game): { x: number; y: number }[] {
  if (game.rules.kinds.wisp === undefined) return [];
  const out: { x: number; y: number }[] = [];
  const goal = game.grid.goal;
  for (const start of game.grid.starts) {
    const steps = Math.max(Math.abs(goal.x - start.x), Math.abs(goal.y - start.y));
    for (let i = 0; i <= steps; i++) out.push({ x: start.x + ((goal.x - start.x) * i) / steps, y: start.y + ((goal.y - start.y) * i) / steps });
  }
  return out;
}

function coverage(game: Game, cell: Cell, reach: number, air: boolean): number {
  let n = 0;
  for (const path of game.paths) for (const p of path) if (Math.hypot(p.x - cell.x, p.y - cell.y) <= reach) n++;
  // Squares cannot hit flyers; the other towers should also watch the flight lines.
  if (air) for (const p of flightCells(game)) if (Math.hypot(p.x - cell.x, p.y - cell.y) <= reach) n += 0.8;
  return n;
}

function bestCell(game: Game, reach: number, air: boolean): Cell | null {
  let best: Cell | null = null;
  let bestScore = -1;
  const onPath = new Set(game.paths.flat());
  for (const cell of game.grid.cells) {
    if (cell.obstacle || game.grid.starts.includes(cell) || cell === game.grid.goal || onPath.has(cell)) continue;
    let score = coverage(game, cell, reach, air);
    if (score === 0) continue;
    for (const n of game.grid.directNeighbours(cell)) if (n.tower) score += 1.5;
    if (cell.tile !== 'normal') score += 3;
    if (score > bestScore) {
      bestScore = score;
      best = cell;
    }
  }
  return best;
}

interface Bot {
  towers: TowerType[];
  energies: DamageType[];
  evolve: TowerType[];
  n: number;
}

function spend(game: Game, bot: Bot): void {
  for (let guard = 0; guard < 20; guard++) {
    const wanted = 3 + 2 * Math.max(1, game.spawner.wave);
    if (game.towers.length < wanted) {
      const type = bot.towers[bot.n % bot.towers.length];
      if (!game.canAfford(type)) return;
      const cell = bestCell(game, type === 'circle' ? 1.6 : 1.45, type !== 'square');
      if (!cell) return;
      // Mostly antimatter and plasma, like a player who has not mastered ion charges.
      const usable = bot.energies.filter((e) => e !== 'ion');
      game.damageType = usable[bot.n % usable.length];
      if (!game.placeTower(type, cell)) return;
      bot.n++;
      continue;
    }
    const ready = game.towers.find((t) => bot.evolve.includes(t.type) && game.canEvolve(t));
    if (ready) {
      game.evolveTower(ready, EVOLUTIONS[ready.type][bot.n++ % 2]);
      continue;
    }
    const upgradable = game.towers.filter((t) => t.level < 4).sort((a, b) => a.upgradeCost - b.upgradeCost);
    const tower = upgradable[0];
    if (!tower) {
      const type = bot.towers[bot.n % bot.towers.length];
      const cell = bestCell(game, 1.6, type !== 'square');
      if (!cell || !game.canAfford(type) || !game.placeTower(type, cell)) return;
      bot.n++;
    } else if (!game.upgradeTower(tower)) {
      return;
    }
  }
}

function useAbilities(game: Game): void {
  const goalX = game.grid.centerX(game.grid.goal);
  const goalY = game.grid.centerY(game.grid.goal);
  const near = (e: Enemy, d: number) => Math.hypot(e.x - goalX, e.y - goalY) < d;
  if (game.enemies.length >= 8) game.useAbility('overclock');
  if (game.enemies.some((e) => near(e, 1.2))) game.useAbility('stasis');
  if (game.enemies.some((e) => near(e, 0.35))) game.useAbility('aegis');
  if (game.canUseAbility('lance') && game.enemies.length >= 5) {
    let best: Enemy | null = null;
    let most = 0;
    for (const e of game.enemies) {
      const count = game.enemies.filter((o) => Math.hypot(o.x - e.x, o.y - e.y) < 0.9).length + (e.mega || e.final ? 4 : 0);
      if (count > most) {
        most = count;
        best = e;
      }
    }
    if (best && most >= 4) game.useAbility('lance', best.x, best.y);
  }
}

function play(mission: Mission, invested: boolean, seed: number) {
  const story = storyUnlocks(mission.index);
  const owned = invested ? ownedBy(mission, 15) : new Set<string>();
  const perks = defaultPerks();
  const bonus = applyLab(owned, perks);
  const game = new Game(seeded(seed));
  game.loadMap(mapData(mission.map), () => ({
    boosters: { damage: 0, range: 0 },
    lives: 10 + bonus.lives,
    money: mission.money + bonus.money,
    rules: {
      ...defaultRules(),
      ...mission.rules,
      difficulty: (mission.rules.difficulty ?? 1) * Number(process.env.DIFF_SCALE ?? 1),
      abilities: story.abilities,
    },
    perks,
  }));
  const bot: Bot = {
    towers: story.towers,
    energies: story.energies,
    evolve: (['circle', 'square', 'triangle'] as TowerType[]).filter((t) => owned.has(`${t}-evolve`)),
    n: 0,
  };
  spend(game, bot);
  game.togglePlayPause();
  for (let i = 0; i < 60 * 60 * 40 && !game.finished; i++) {
    if (i % 30 === 0) {
      spend(game, bot);
      useAbilities(game);
    }
    game.step(STEP);
    game.drainEvents();
  }
  return { won: game.finished && !game.playerDied, lives: game.lives, wave: game.spawner.wave, minutes: game.time / 60 };
}

describe.skipIf(!process.env.BALANCE)('campaign balance report', () => {
  it('prints how a fresh and an invested player fare on each mission', () => {
    const lines: string[] = [];
    const only = process.env.MISSION ? new Set(process.env.MISSION.split(',')) : null;
    for (const mission of MISSIONS) {
      if (only && !only.has(mission.id)) continue;
      const cells: string[] = [];
      for (const invested of [false, true]) {
        const runs = [1, 2, 3, 4, 5, 6].map((seed) => play(mission, invested, seed));
        const wins = runs.filter((r) => r.won);
        const avg = (f: (r: (typeof runs)[number]) => number, list = runs) =>
          list.length ? (list.reduce((s, r) => s + f(r), 0) / list.length).toFixed(1) : '-';
        cells.push(`${invested ? 'lab' : 'fresh'} ${wins.length}/6 lives ${avg((r) => r.lives, wins)} wave ${avg((r) => r.wave)} min ${avg((r) => r.minutes)}`);
      }
      lines.push(`${mission.id} ${mission.title.padEnd(14)} d=${mission.rules.difficulty}  ${cells.join('   |   ')}`);
    }
    writeFileSync(process.env.BALANCE_OUT ?? '/tmp/balance.txt', `${lines.join('\n')}\n`);
  }, 1800000);
});
