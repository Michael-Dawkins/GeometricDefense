import { describe, expect, it } from 'vitest';
import { MAP_DATA } from '../src/data/maps';
import { fromHsv, neonPair, rgb, toHsv } from '../src/sim/color';
import { STEP } from '../src/sim/game';
import { Grid } from '../src/sim/grid';
import { arena, makeGame, seconds, steps } from './helpers';

describe('maps and path finding', () => {
  it('every map has a path from each spawner to the goal', () => {
    for (const [id, data] of Object.entries(MAP_DATA)) {
      const grid = new Grid(data);
      for (const start of grid.starts) {
        const path = grid.findPath(start, grid.goal);
        expect(path, id).not.toBeNull();
        expect(path![0]).toBe(start);
        expect(path![path!.length - 1]).toBe(grid.goal);
        for (let i = 1; i < path!.length; i++) {
          expect(Math.abs(path![i - 1].x - path![i].x) + Math.abs(path![i - 1].y - path![i].y)).toBe(1);
          expect(path![i].obstacle).toBe(false);
        }
      }
    }
  });

  it('refuses a tower that would wall the enemies in', () => {
    const game = makeGame({ map: 'flappy' });
    // Column 2 of "flappy" is a wall with a single gap at y = 1.
    const gap = game.grid.at(2, 1);
    expect(game.canPlaceTower(gap)).toBe(false);
    expect(game.placeTower('circle', gap)).toBeNull();
    expect(game.money).toBe(600);
    expect(game.placeTower('circle', game.grid.start)).toBeNull();
    expect(game.placeTower('circle', game.grid.at(2, 0))).toBeNull();
  });

  it('keeps a route open for both spawners on a two-gate map', () => {
    const game = makeGame({ map: 'gates2', money: 100000 });
    expect(game.paths.length).toBe(2);
    // Wall off the top gate's corridor cell by cell: the last cell must be refused.
    let refused = 0;
    for (let y = 6; y >= 0; y--) {
      if (!game.placeTower('circle', game.grid.at(1, y))) refused++;
    }
    expect(refused).toBeGreaterThan(0);
    expect(game.paths.every((p) => p[p.length - 1] === game.grid.goal)).toBe(true);
  });

  it('shows where enemies would go before a tower is placed', () => {
    const game = arena();
    const onPath = game.globalPath[5];
    const preview = game.previewPath(onPath)!;
    expect(preview.includes(onPath)).toBe(false);
    expect(preview.length).toBeGreaterThan(game.globalPath.length);
    expect(onPath.obstacle).toBe(false);
  });
});

describe('economy', () => {
  it('buys, upgrades and sells', () => {
    const game = makeGame({ map: 'flappy' });
    const tower = game.placeTower('circle', game.grid.at(1, 5))!;
    expect(game.money).toBe(550);
    expect(game.towerDps(tower)).toBeCloseTo(11.25); // antimatter: -25 %
    expect(game.upgradeTower(tower)).toBe(true);
    expect(game.money).toBe(450);
    expect(tower.upgradeCost).toBeCloseTo(166.667, 2);
    expect(game.sellValue(tower)).toBe(75);
    game.sellTower(tower);
    expect(game.money).toBe(525);
    expect(game.grid.at(1, 5)!.obstacle).toBe(false);
    expect(game.stats.sold).toBe(1);
    expect(game.stats.built.circle).toBe(1);
  });

  it('booster tiles raise damage and range', () => {
    const game = makeGame({ map: 'flappy', boosters: { damage: 1, range: 1 } });
    const a = game.placeTower('circle', game.grid.at(4, 5))!;
    const b = game.placeTower('circle', game.grid.at(4, 7))!;
    expect(game.placeBooster('damage', a.cell)).toBe(true);
    expect(game.placeBooster('damage', b.cell)).toBe(false);
    expect(game.placeBooster('range', b.cell)).toBe(true);
    expect(game.towerDamage(a)).toBeCloseTo(15 * 1.25);
    expect(game.towerCellRange(b)).toBe(2);
  });

  it('a harder mission has tougher enemies for the same bounty', () => {
    const easy = arena({ money: 600 });
    const hard = arena({ money: 600, rules: { difficulty: 1.5 } });
    const a = easy.spawnNow('triangle');
    const b = hard.spawnNow('triangle');
    expect(a.maxHp).toBeCloseTo(134);
    expect(b.maxHp).toBeCloseTo(201);
    easy.damageEnemy(a, 1e6, 'plasma');
    hard.damageEnemy(b, 1e6, 'plasma');
    expect(easy.money).toBe(hard.money);
  });

  it('quick kills build a combo that raises bounties', () => {
    const game = arena({ money: 0 });
    const kill = () => game.damageEnemy(game.spawnNow('triangle'), 1e6, 'plasma');
    kill();
    expect(game.money).toBe(13); // 13 x 1.03, rounded down
    for (let i = 0; i < 9; i++) kill();
    expect(game.combo.count).toBe(10);
    expect(game.comboMultiplier).toBeCloseTo(1.3);
    expect(game.drainEvents().filter((e) => e.type === 'combo').length).toBe(2);
    seconds(game, 2);
    kill();
    expect(game.combo.count).toBe(1);
    expect(game.stats.bestCombo).toBe(10);
  });

  it('Lab perks change the numbers', () => {
    const game = arena({
      perks: { damage: { circle: 1.2, square: 1, triangle: 1 }, range: { circle: 1.1, square: 1, triangle: 1 }, bounty: 1.5, sellRatio: 0.7, plasmaLink: 5, trinity: 10 },
    });
    const tower = game.placeTower('circle', game.grid.at(3, 6))!;
    expect(game.towerDamage(tower)).toBeCloseTo(15 * 0.75 * 1.2);
    expect(game.towerCellRange(tower)).toBeCloseTo(1.1);
    expect(game.sellValue(tower)).toBe(35);
    const money = game.money;
    game.damageEnemy(game.spawnNow('triangle'), 1e6, 'plasma');
    expect(game.money).toBe(money + Math.floor(13 * 1.5 * 1.03));
  });
});

describe('waves', () => {
  it('start by themselves, and calling them early pays', () => {
    const game = makeGame({ lives: 1000 });
    game.togglePlayPause();
    expect(game.spawner.wave).toBe(1);
    expect(game.spawner.total).toBe(12);
    expect(game.earlyBonus).toBe(0);
    for (let i = 0; i < 60 * 30 && game.spawner.countdown === null; i++) game.step(STEP);
    const bonus = game.earlyBonus;
    expect(bonus).toBeGreaterThan(20);
    const money = game.money;
    game.startNextWave();
    expect(game.money).toBe(money + bonus);
    for (let i = 0; i < 60 * 60 && game.spawner.wave === 2; i++) game.step(STEP);
    expect(game.spawner.wave).toBe(3);
  });

  it('only sends the kinds the mission allows, and spreads them over the spawners', () => {
    const game = makeGame({ map: 'gates2', lives: 1000, rules: { kinds: { triangle: 1, wisp: 2 }, megaWaves: [] } });
    game.togglePlayPause();
    const seen = new Set<string>();
    const lanes = new Set<number>();
    for (let i = 0; i < 60 * 60; i++) {
      game.step(STEP);
      for (const e of game.drainEvents()) {
        if (e.type === 'enemySpawned') {
          seen.add(`${e.enemy.type}@${game.spawner.wave}`);
          lanes.add(e.enemy.lane);
        }
      }
    }
    expect([...seen].every((s) => s.startsWith('triangle') || s.startsWith('wisp'))).toBe(true);
    expect(seen.has('wisp@1')).toBe(false);
    expect([...seen].some((s) => s.startsWith('wisp'))).toBe(true);
    expect(lanes.size).toBe(2);
  });

  it('a lost game stops and waits for a restart', () => {
    const game = makeGame();
    game.togglePlayPause();
    const events: string[] = [];
    for (let i = 0; i < 60 * 120 && !game.finished; i++) {
      game.step(STEP);
      for (const e of game.drainEvents()) events.push(e.type);
    }
    expect(events).toContain('gameOver');
    expect(game.playerDied).toBe(true);
    expect(game.playing).toBe(false);
    expect(game.lives).toBe(0);
    game.togglePlayPause();
    expect(game.playing).toBe(false);
    game.reloadMap();
    expect(game.lives).toBe(10);
    expect(game.spawner.wave).toBe(0);
    expect(game.finished).toBe(false);
  });

  it('a strong defence wins, giants included', () => {
    const game = makeGame({ seed: 7, money: 1e6, rules: { difficulty: 0.5 } });
    for (let x = 2; x < 16; x++) {
      for (const y of [3, 5]) {
        const tower = game.placeTower(x % 2 ? 'circle' : 'square', game.grid.at(x, y))!;
        while (game.upgradeTower(tower));
      }
    }
    let won = false;
    let megas = 0;
    const cleared: number[] = [];
    game.togglePlayPause();
    for (let i = 0; i < 60 * 900 && !won; i++) {
      game.step(STEP);
      for (const e of game.drainEvents()) {
        if (e.type === 'win') won = true;
        if (e.type === 'enemyDied' && e.mega) megas++;
        if (e.type === 'waveCleared') cleared.push(e.wave);
      }
    }
    expect(won).toBe(true);
    expect(megas).toBe(2);
    expect(cleared[cleared.length - 1]).toBe(10);
    expect(game.lives).toBe(10);
    expect(game.score).toBeGreaterThan(500);
  });

  it('survival never ends', () => {
    const game = makeGame({ seed: 3, money: 1e7, rules: { endless: true, waves: 3, difficulty: 0.2 } });
    for (let x = 2; x < 16; x++) {
      for (const y of [3, 5]) {
        const tower = game.placeTower('square', game.grid.at(x, y))!;
        while (game.upgradeTower(tower));
      }
    }
    game.togglePlayPause();
    for (let i = 0; i < 60 * 400 && game.spawner.wave < 6; i++) {
      if (game.canStartWave) game.startNextWave();
      game.step(STEP);
    }
    expect(game.spawner.wave).toBe(6);
    expect(game.finished).toBe(false);
    expect(game.isMegaWave(5)).toBe(true);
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
    expect(neonPair(rgb(1, 0, 0)).core).toEqual(rgb(1, 0.75, 0.75));
    steps(arena(), 1);
  });
});
