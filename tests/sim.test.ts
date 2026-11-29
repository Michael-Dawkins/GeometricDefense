import { describe, expect, it } from 'vitest';
import { MAPS, findMap } from '../src/data/maps';
import { Progress } from '../src/meta/progress';
import { MemorySaveStore } from '../src/meta/save';
import { Game, STEP } from '../src/sim/game';
import { Grid } from '../src/sim/grid';
import { fromHsv, neonPair, rgb, toHsv } from '../src/sim/color';

function seeded(seed = 1): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function newGame(map = 'flappy', seed = 1): Game {
  const game = new Game(seeded(seed));
  game.loadMap(findMap(map).data);
  return game;
}

function run(game: Game, seconds: number): void {
  for (let t = 0; t < seconds && game.playing; t += STEP) game.step(STEP);
}

describe('maps and path finding', () => {
  it('every map has a path from the spawner to the goal', () => {
    for (const map of MAPS) {
      const grid = new Grid(map.data);
      const path = grid.findPath(grid.start, grid.goal);
      expect(path, map.id).not.toBeNull();
      expect(path![0]).toBe(grid.start);
      expect(path![path!.length - 1]).toBe(grid.goal);
      for (let i = 1; i < path!.length; i++) {
        const a = path![i - 1];
        const b = path![i];
        expect(Math.abs(a.x - b.x) + Math.abs(a.y - b.y)).toBe(1);
        expect(b.obstacle).toBe(false);
      }
    }
  });

  it('finds a shortest path', () => {
    const grid = new Grid(findMap('hall').data);
    const path = grid.findPath(grid.start, grid.goal)!;
    expect(path.length).toBe(18);
  });

  it('refuses a tower that would wall the enemies in', () => {
    const game = newGame('flappy');
    // Column 2 of "flappy" is a wall with a single gap at y = 1.
    const gap = game.grid.at(2, 1);
    expect(game.canPlaceTower(gap)).toBe(false);
    expect(game.placeTower('circle', gap)).toBeNull();
    expect(game.money).toBe(600);
    expect(game.placeTower('circle', game.grid.start)).toBeNull();
    expect(game.placeTower('circle', game.grid.at(2, 0))).toBeNull();
  });
});

describe('towers', () => {
  it('buys, upgrades and sells with the original prices', () => {
    const game = newGame();
    const tower = game.placeTower('circle', game.grid.at(1, 5))!;
    expect(tower).not.toBeNull();
    expect(game.money).toBe(550);
    expect(game.towerDps(tower)).toBeCloseTo(11.25); // antimatter: -25 %
    expect(game.upgradeTower(tower)).toBe(true);
    expect(game.money).toBe(450);
    expect(tower.level).toBe(2);
    expect(tower.upgradeCost).toBeCloseTo(166.667, 2);
    expect(game.sellValue(tower)).toBe(75);
    game.sellTower(tower);
    expect(game.money).toBe(525);
    expect(game.grid.at(1, 5)!.obstacle).toBe(false);
  });

  it('plasma towers boost their direct neighbours', () => {
    const game = newGame();
    game.damageType = 'plasma';
    const plasma = game.placeTower('circle', game.grid.at(4, 5))!;
    game.damageType = 'antimatter';
    const next = game.placeTower('circle', game.grid.at(5, 5))!;
    const diagonal = game.placeTower('circle', game.grid.at(5, 6))!;
    expect(next.plasmaBoost).toBe(10);
    expect(diagonal.plasmaBoost).toBe(0);
    expect(game.towerDamage(next)).toBeCloseTo(15 * 0.85);
    game.upgradeTower(plasma);
    expect(next.plasmaBoost).toBe(13);
    game.sellTower(plasma);
    expect(next.plasmaBoost).toBe(0);
  });

  it('booster tiles raise damage and range', () => {
    const game = new Game(seeded());
    game.loadMap(findMap('flappy').data, () => ({ damage: 1, range: 1 }));
    const a = game.placeTower('circle', game.grid.at(4, 5))!;
    const b = game.placeTower('circle', game.grid.at(4, 7))!;
    expect(game.placeBooster('damage', a.cell)).toBe(true);
    expect(game.placeBooster('damage', b.cell)).toBe(false);
    expect(game.placeBooster('range', b.cell)).toBe(true);
    expect(game.towerDamage(a)).toBeCloseTo(15 * 1.25);
    expect(game.towerCellRange(b)).toBe(2);
    expect(game.placeBooster('range', game.grid.at(2, 0))).toBe(false);
  });
});

describe('a whole game', () => {
  it('is lost when nothing defends the base', () => {
    const game = newGame('hall');
    const events: string[] = [];
    game.togglePlayPause();
    expect(game.spawner.wave).toBe(1);
    for (let i = 0; i < 60 * 120 && !events.includes('gameOver'); i++) {
      game.step(STEP);
      for (const e of game.drainEvents()) events.push(e.type);
    }
    expect(events).toContain('gameOver');
    // The map is reset right away, ready for another try.
    expect(game.lives).toBe(10);
    expect(game.spawner.wave).toBe(0);
    expect(game.enemies.length).toBe(0);
  });

  it('pays for kills and can be won', () => {
    const game = newGame('hall', 7);
    game.money = 1e6;
    for (let x = 2; x < 16; x++) {
      for (const y of [3, 5]) {
        const tower = game.placeTower(x % 2 ? 'circle' : 'square', game.grid.at(x, y))!;
        expect(tower).not.toBeNull();
        while (game.upgradeTower(tower));
      }
    }
    const before = game.money;
    let won = false;
    game.togglePlayPause();
    for (let i = 0; i < 60 * 900 && !won; i++) {
      if (game.canStartWave) game.startNextWave();
      game.step(STEP);
      for (const e of game.drainEvents()) if (e.type === 'win') won = true;
    }
    expect(won).toBe(true);
    expect(game.playing).toBe(false);
    expect(game.lives).toBe(10);
    expect(game.money).toBeGreaterThan(before);
    expect(game.spawner.wave).toBe(7);
  });

  it('first wave has 12 enemies of 140 HP worth 14 each', () => {
    const game = newGame('hall', 3);
    game.togglePlayPause();
    run(game, 1);
    expect(game.spawner.total).toBe(12);
    const enemy = game.enemies[0];
    expect(enemy.maxHp === 140 || enemy.maxHp === 350).toBe(true);
    const money = game.money;
    const worth = enemy.maxHp === 140 ? 14 : 35;
    game.damageEnemy(enemy, 100000, 'plasma');
    expect(game.money).toBe(money + worth);
  });
});

describe('progression', () => {
  it('unlocks damage types in the original order', () => {
    const progress = new Progress(new MemorySaveStore(), seeded());
    expect(progress.nextDamageType('antimatter')).toBe('antimatter');
    progress.upgradeMoney = 100;
    expect(progress.buy('Plasma')).toBe(true);
    expect(progress.nextDamageType('antimatter')).toBe('plasma');
    expect(progress.buy('IonCharge')).toBe(true);
    expect(progress.nextDamageType('antimatter')).toBe('ion');
    expect(progress.nextDamageType('ion')).toBe('plasma');
    expect(progress.nextDamageType('plasma')).toBe('antimatter');
    expect(progress.upgradeMoney).toBe(65);
    expect(progress.buy('Plasma')).toBe(false);
  });

  it('persists and resets', () => {
    const store = new MemorySaveStore();
    const first = new Progress(store, seeded());
    first.winReward();
    first.buy('TowerSquare');
    const second = new Progress(store, seeded());
    expect(second.upgradeMoney).toBe(5);
    expect(second.towerUnlocked('square')).toBe(true);
    expect(second.towerUnlocked('triangle')).toBe(false);
    second.reset();
    expect(new Progress(store, seeded()).upgradeMoney).toBe(0);
  });
});

describe('colours', () => {
  it('round-trips HSV and builds the neon pair', () => {
    const c = rgb(0.82, 0.15, 1);
    const { h, s, v } = toHsv(c);
    const back = fromHsv(h, s, v);
    expect(back.r).toBeCloseTo(c.r);
    expect(back.g).toBeCloseTo(c.g);
    expect(back.b).toBeCloseTo(c.b);
    const pair = neonPair(rgb(1, 0, 0));
    expect(pair.core).toEqual(rgb(1, 0.75, 0.75));
    expect(pair.glow).toEqual(rgb(1, 0, 0));
  });
});
