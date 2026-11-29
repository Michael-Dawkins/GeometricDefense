import { describe, expect, it } from 'vitest';
import { findMap } from '../src/data/maps';
import { Game, STEP } from '../src/sim/game';

/** A paused-clock game on "Neon hall" (difficulty 1) with plenty of money. */
function arena(): Game {
  let s = 5;
  const game = new Game(() => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  });
  game.loadMap(findMap('hall').data, undefined, 1);
  game.money = 100000;
  game.playing = true;
  return game;
}

function steps(game: Game, count: number): void {
  for (let i = 0; i < count; i++) game.step(STEP);
}

describe('enemies', () => {
  it('a circle hides behind a shield worth a quarter of its life', () => {
    const game = arena();
    const enemy = game.spawnNow('circle');
    expect(enemy.shield).toBeCloseTo(33.5);
    game.damageEnemy(enemy, 20, 'plasma');
    expect(enemy.hp).toBeCloseTo(134);
    expect(enemy.shield).toBeCloseTo(13.5);
    steps(game, 60); // a third of the shield comes back every second
    expect(enemy.shield).toBeCloseTo(13.5 + 33.5 / 3, 1);
    game.damageEnemy(enemy, 50, 'plasma');
    expect(enemy.shieldDestroyed).toBe(true);
    const hp = enemy.hp;
    expect(hp).toBeLessThan(134);
    steps(game, 120);
    game.damageEnemy(enemy, 10, 'plasma');
    expect(enemy.hp).toBeCloseTo(hp - 10); // a broken shield never comes back
  });

  it('antimatter slows, a wounded triangle runs, a hexagon cannot be slowed', () => {
    const game = arena();
    const enemy = game.spawnNow('triangle');
    steps(game, 2);
    const speedOver = (who: typeof enemy, n: number) => {
      const x = who.x;
      steps(game, n);
      return (who.x - x) / (n * STEP);
    };
    expect(speedOver(enemy, 6)).toBeCloseTo(0.5);
    game.damageEnemy(enemy, 1, 'antimatter');
    expect(speedOver(enemy, 6)).toBeCloseTo(0.25);
    steps(game, 12);
    game.damageEnemy(enemy, 105, 'plasma');
    expect(enemy.speedUp).toBe(true);
    expect(speedOver(enemy, 6)).toBeCloseTo(1);

    const tank = game.spawnNow('hexagon');
    steps(game, 2);
    game.damageEnemy(tank, 1, 'antimatter');
    expect(speedOver(tank, 6)).toBeCloseTo(0.36);
    expect(tank.maxHp).toBeCloseTo(134 * 2.3);
  });

  it('a square heals its neighbours', () => {
    const game = arena();
    const enemy = game.spawnNow('square');
    game.damageEnemy(enemy, 100, 'plasma');
    enemy.nextHeal = game.time;
    steps(game, 2);
    expect(enemy.hp).toBeCloseTo(34 + 0.4 * 134);
  });

  it('a diamond splits into two shards that do not split again', () => {
    const game = arena();
    const enemy = game.spawnNow('diamond');
    steps(game, 30);
    game.damageEnemy(enemy, 1e6, 'plasma');
    steps(game, 1);
    expect(game.enemies.length).toBe(2);
    expect(game.enemies.every((e) => e.shard && e.type === 'diamond')).toBe(true);
    expect(game.enemies[0].maxHp).toBeCloseTo(enemy.maxHp * 0.35);
    for (const shard of [...game.enemies]) game.damageEnemy(shard, 1e6, 'plasma');
    steps(game, 1);
    expect(game.enemies.length).toBe(0);
  });

  it('a giant costs five lives', () => {
    const game = arena();
    const mega = game.spawnNow('hexagon', { mega: true });
    expect(mega.maxHp).toBeCloseTo(134 * 11);
    const goal = game.grid.goal;
    mega.x = game.grid.centerX(goal) - 0.01;
    mega.y = game.grid.centerY(goal);
    mega.pathIndex = game.globalPath.length - 1;
    steps(game, 10);
    expect(game.lives).toBe(5);
  });
});

describe('towers in action', () => {
  it('a triangle turns to its target and fires three piercing lasers', () => {
    const game = arena();
    game.damageType = 'plasma';
    // The hall path runs along y = 4; the tower sits just above it.
    const tower = game.placeTower('triangle', game.grid.at(3, 5))!;
    const enemy = game.spawnNow('triangle');
    for (let i = 0; i < 60 * 8 && game.lasers.length === 0; i++) game.step(STEP);
    expect(game.lasers.length).toBe(3);
    const toEnemy = (Math.atan2(enemy.y - tower.y, enemy.x - tower.x) * 180) / Math.PI;
    expect(tower.aim).toBeCloseTo(toEnemy, 0);
    expect(game.lasers.map((l) => Math.round(l.angle - tower.aim))).toEqual([0, 120, -120]);
    expect(game.lasers[0].damage).toBeCloseTo(14 * 1.1);
    steps(game, 10);
    expect(enemy.hp).toBeCloseTo(134 - 14 * 1.1);
    // It respects its rate of fire.
    steps(game, 20);
    expect(game.lasers.length).toBeLessThanOrEqual(3);
  });

  it('a circle shoots the first enemy in range', () => {
    const game = arena();
    const tower = game.placeTower('circle', game.grid.at(3, 5))!;
    const enemy = game.spawnNow('triangle');
    for (let i = 0; i < 60 * 8 && game.bullets.length === 0; i++) game.step(STEP);
    expect(game.bullets.length).toBe(1);
    expect(tower.targets[0]).toBe(enemy);
    steps(game, 20);
    expect(enemy.hp).toBeCloseTo(134 - 15 * 0.75);
    expect(enemy.flash).not.toBeNull();
  });

  it('an ion square charges up and discharges on a long press', () => {
    const game = arena();
    game.damageType = 'ion';
    const tower = game.placeTower('square', game.grid.at(3, 5))!;
    const enemy = game.spawnNow('hexagon');
    for (let i = 0; i < 60 * 8 && tower.charge === 0; i++) game.step(STEP);
    expect(tower.attacking).toBe(true);
    steps(game, 30);
    expect(tower.charge).toBeGreaterThan(0);
    expect(tower.charge).toBeLessThanOrEqual(game.maxCharge(tower));
    const charge = tower.charge;

    game.pressTower(tower);
    steps(game, 6);
    expect(tower.charging).toBe(false); // still a simple tap
    game.releaseTower(tower);
    game.pressTower(tower);
    steps(game, 30);
    expect(tower.charging).toBe(true);
    const before = enemy.hp;
    steps(game, 45);
    expect(tower.charge).toBeLessThan(charge); // spent, then refilling
    expect(tower.holdStart).toBeNull();
    expect(enemy.hp).toBeLessThan(before);
  });
});

describe('towers working together', () => {
  it('an antimatter neighbour makes hits slow, an ion neighbour collects charge', () => {
    const game = arena();
    game.damageType = 'plasma';
    const shooter = game.placeTower('circle', game.grid.at(3, 5))!;
    expect(shooter.slowLink).toBe(false);
    game.damageType = 'antimatter';
    game.placeTower('circle', game.grid.at(3, 6));
    game.damageType = 'ion';
    const battery = game.placeTower('circle', game.grid.at(2, 5))!;
    expect(shooter.slowLink).toBe(true);
    expect(shooter.ionLinks).toEqual([battery]);
    expect(game.towerBonuses(shooter)).toContain('slows (antimatter link)');

    const enemy = game.spawnNow('triangle');
    for (let i = 0; i < 60 * 8 && enemy.slowUntil < 0; i++) game.step(STEP);
    expect(enemy.slowUntil).toBeGreaterThan(0);
    expect(battery.charge).toBeGreaterThan(0);
  });

  it('touching both other shapes gives the trinity bonus', () => {
    const game = arena();
    const circle = game.placeTower('circle', game.grid.at(5, 6))!;
    game.placeTower('square', game.grid.at(4, 6));
    expect(circle.trinity).toBe(false);
    const triangle = game.placeTower('triangle', game.grid.at(6, 6))!;
    expect(circle.trinity).toBe(true);
    expect(triangle.trinity).toBe(false);
    expect(game.towerDamage(circle)).toBeCloseTo(15 * (1 - 0.25 + 0.2));
    expect(game.linkedPairs().length).toBe(2);
    game.sellTower(triangle);
    expect(circle.trinity).toBe(false);
  });

  it('shows where enemies would go before a tower is placed', () => {
    const game = arena();
    const onPath = game.globalPath[5];
    const preview = game.previewPath(onPath)!;
    expect(preview).not.toBeNull();
    expect(preview.includes(onPath)).toBe(false);
    expect(preview.length).toBeGreaterThan(game.globalPath.length);
    expect(onPath.obstacle).toBe(false);
  });
});
