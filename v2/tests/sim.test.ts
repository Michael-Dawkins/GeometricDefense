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
    game.loadMap(findMap('flappy').data, () => ({ boosters: { damage: 1, range: 1 }, lives: 10, money: 600 }));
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
    const game = new Game(seeded(7));
    game.loadMap(findMap('hall').data, undefined, 0.5);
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
    let megas = 0;
    game.togglePlayPause();
    for (let i = 0; i < 60 * 900 && !won; i++) {
      game.step(STEP);
      for (const e of game.drainEvents()) {
        if (e.type === 'win') won = true;
        if (e.type === 'enemyDied' && e.mega) megas++;
      }
    }
    expect(won).toBe(true);
    expect(megas).toBe(2); // waves 5 and 10 end with a giant
    expect(game.playing).toBe(false);
    expect(game.lives).toBe(10);
    expect(game.money).toBeGreaterThan(before);
    expect(game.spawner.wave).toBe(10);
    expect(game.score).toBeGreaterThan(500);
  });

  it('waves start by themselves, and calling them early pays', () => {
    const game = newGame('hall', 3);
    game.lives = 1000; // nothing defends the base in this test
    game.togglePlayPause();
    expect(game.spawner.wave).toBe(1);
    expect(game.spawner.total).toBe(12);
    expect(game.earlyBonus).toBe(0);
    for (let i = 0; i < 60 * 30 && game.spawner.countdown === null; i++) game.step(STEP);
    expect(game.canStartWave).toBe(true);
    const bonus = game.earlyBonus;
    expect(bonus).toBeGreaterThan(20);
    const money = game.money;
    game.startNextWave();
    expect(game.money).toBe(money + bonus);
    expect(game.spawner.wave).toBe(2);
    // Left alone, the following wave comes when the countdown runs out.
    for (let i = 0; i < 60 * 60 && game.spawner.wave === 2 && game.lives > 0; i++) game.step(STEP);
    expect(game.spawner.wave).toBe(3);
  });

  it('a harder map has tougher enemies for the same bounty', () => {
    const easy = newGame('hall', 3);
    const hard = new Game(seeded(3));
    hard.loadMap(findMap('hall').data, undefined, 1.5);
    const a = easy.spawnNow('triangle');
    const b = hard.spawnNow('triangle');
    expect(a.maxHp).toBeCloseTo(134);
    expect(b.maxHp).toBeCloseTo(201);
    easy.damageEnemy(a, 1e6, 'plasma');
    hard.damageEnemy(b, 1e6, 'plasma');
    expect(easy.money).toBe(613);
    expect(hard.money).toBe(613);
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
    const reward = first.winReward('flappy', 3, 1234);
    expect(reward.points).toBe(25);
    expect(reward.newBest).toBe(true);
    first.winReward('flappy', 1, 999); // a worse game does not lower the record
    first.buy('TowerSquare');
    first.buy('Bastion');
    const second = new Progress(store, seeded());
    expect(second.upgradeMoney).toBe(5);
    expect(second.stars('flappy')).toBe(3);
    expect(second.records.flappy.score).toBe(1234);
    expect(second.mapUnlocked(['flappy', 'hall', 'field'], 1)).toBe(true);
    expect(second.mapUnlocked(['flappy', 'hall', 'field'], 2)).toBe(false);
    expect(second.gameSetup().lives).toBe(15);
    expect(second.gameSetup().money).toBe(600);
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
