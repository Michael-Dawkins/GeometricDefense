// A crude automatic player, used to tune the balance. It is not part of the
// normal test run:  BALANCE=1 npx vitest run tests/balance.bot.test.ts
import { writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { MAPS } from '../src/data/maps';
import { Game, STEP } from '../src/sim/game';
import type { Cell, DamageType, TowerType } from '../src/sim/types';

interface Profile {
  name: string;
  towers: TowerType[];
  types: DamageType[];
  money: number;
  lives: number;
  /** Calls the next wave as soon as it can. */
  rush: boolean;
}

const PROFILES: Profile[] = [
  { name: 'beginner', towers: ['circle'], types: ['antimatter'], money: 600, lives: 10, rush: false },
  { name: 'mid', towers: ['circle', 'square', 'triangle'], types: ['antimatter'], money: 600, lives: 10, rush: false },
  { name: 'expert', towers: ['circle', 'square', 'triangle'], types: ['antimatter', 'plasma', 'antimatter'], money: 750, lives: 15, rush: false },
  { name: 'rusher', towers: ['circle', 'square', 'triangle'], types: ['antimatter', 'plasma', 'antimatter'], money: 750, lives: 15, rush: true },
];

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function coverage(game: Game, cell: Cell, reach: number): number {
  let n = 0;
  for (const p of game.globalPath) {
    if (Math.hypot(p.x - cell.x, p.y - cell.y) <= reach) n++;
  }
  return n;
}

function bestCell(game: Game, reach: number): Cell | null {
  let best: Cell | null = null;
  let bestScore = -1;
  for (const cell of game.grid.cells) {
    if (cell.obstacle || cell === game.grid.start || cell === game.grid.goal) continue;
    if (game.globalPath.includes(cell)) continue; // this bot does not maze
    let score = coverage(game, cell, reach);
    if (score === 0) continue;
    for (const n of game.grid.directNeighbours(cell)) if (n.tower) score += 1.5;
    if (cell.tile === 'damageBooster' || cell.tile === 'rangeBooster') score += 3;
    if (score > bestScore) {
      bestScore = score;
      best = cell;
    }
  }
  return best;
}

function spend(game: Game, profile: Profile, counter: { n: number }): void {
  for (let guard = 0; guard < 20; guard++) {
    const wanted = 3 + 2 * Math.max(1, game.spawner.wave);
    if (game.towers.length < wanted) {
      const type = profile.towers[counter.n % profile.towers.length];
      if (!game.canAfford(type)) return;
      const cell = bestCell(game, type === 'circle' ? 1.6 : 1.45);
      if (!cell) return;
      game.damageType = profile.types[counter.n % profile.types.length];
      if (!game.placeTower(type, cell)) return;
      counter.n++;
    } else {
      const upgradable = game.towers
        .filter((t) => t.level < 4)
        .sort((a, b) => a.upgradeCost - b.upgradeCost || coverage(game, b.cell, 1.6) - coverage(game, a.cell, 1.6));
      const tower = upgradable[0];
      if (!tower) {
        const type = profile.towers[counter.n % profile.towers.length];
        const cell = bestCell(game, 1.6);
        if (!cell || !game.canAfford(type) || !game.placeTower(type, cell)) return;
        counter.n++;
      } else if (!game.upgradeTower(tower)) {
        return;
      }
    }
  }
}

function play(mapIndex: number, profile: Profile, seed: number) {
  const game = new Game(seeded(seed));
  game.loadMap(MAPS[mapIndex].data, () => ({ boosters: { damage: 0, range: 0 }, lives: profile.lives, money: profile.money }), Number(process.env.DIFF ?? MAPS[mapIndex].difficulty));
  const counter = { n: 0 };
  spend(game, profile, counter);
  game.togglePlayPause();
  let outcome = 'timeout';
  let wave = 0;
  let lives = game.lives;
  for (let i = 0; i < 60 * 60 * 30; i++) {
    if (i % 30 === 0) {
      spend(game, profile, counter);
      if (profile.rush && game.canStartWave) game.startNextWave();
    }
    wave = Math.max(wave, game.spawner.wave);
    lives = game.lives;
    game.step(STEP);
    const events = game.drainEvents();
    if (events.some((e) => e.type === 'gameOver')) {
      outcome = 'lost';
      lives = 0;
      break;
    }
    if (events.some((e) => e.type === 'win')) {
      outcome = 'won';
      break;
    }
  }
  return { outcome, wave, lives, minutes: game.time / 60, score: game.score };
}

describe.skipIf(!process.env.BALANCE)('balance report', () => {
  it('prints how each kind of player fares on each map', () => {
    const lines: string[] = [];
    for (const profile of PROFILES) {
      lines.push(`\n== ${profile.name}`);
      MAPS.forEach((map, index) => {
        const runs = [1, 2, 3, 4, 5, 6].map((seed) => play(index, profile, seed));
        const wins = runs.filter((r) => r.outcome === 'won');
        const avg = (f: (r: (typeof runs)[number]) => number, list = runs) =>
          list.length ? (list.reduce((s, r) => s + f(r), 0) / list.length).toFixed(1) : '-';
        lines.push(
          `${map.label.padEnd(15)} wins ${wins.length}/6  lives ${avg((r) => r.lives, wins)}  wave ${avg((r) => r.wave)}  min ${avg((r) => r.minutes)}`,
        );
      });
    }
    writeFileSync(process.env.BALANCE_OUT ?? '/tmp/balance.txt', lines.join('\n') + '\n');
  }, 600000);
});
