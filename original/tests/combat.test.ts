import { describe, expect, it } from 'vitest';
import { findMap } from '../src/data/maps';
import { Game, STEP } from '../src/sim/game';

/** A game on "Neon hall" whose random rolls are scripted. */
function scripted(rolls: number[]): Game {
  let i = 0;
  const game = new Game(() => rolls[i++ % rolls.length]);
  game.loadMap(findMap('hall').data);
  game.money = 100000;
  return game;
}

function steps(game: Game, count: number): void {
  for (let i = 0; i < count; i++) game.step(STEP);
}

// Rolls are consumed in this order for each enemy: type, boss, heal delay.
const CIRCLE = [0.1, 0.9, 0.5];
const SQUARE = [0.5, 0.9, 0.99];
const TRIANGLE = [0.9, 0.9, 0.5];

describe('enemies', () => {
  it('a circle hides behind a shield worth a quarter of its life', () => {
    const game = scripted(CIRCLE);
    game.togglePlayPause();
    steps(game, 2);
    const enemy = game.enemies[0];
    expect(enemy.type).toBe('circle');
    expect(enemy.shield).toBe(35);
    game.damageEnemy(enemy, 20, 'plasma');
    expect(enemy.hp).toBe(140);
    expect(enemy.shield).toBe(15);
    steps(game, 60); // a third of the shield comes back every second
    expect(enemy.shield).toBeCloseTo(15 + 35 / 3, 1);
    game.damageEnemy(enemy, 50, 'plasma');
    expect(enemy.shieldDestroyed).toBe(true);
    expect(enemy.hp).toBeCloseTo(140 - (50 - enemy.shieldMax + (35 - 15 - 35 / 3)), 0);
    const hp = enemy.hp;
    steps(game, 120);
    game.damageEnemy(enemy, 10, 'plasma');
    expect(enemy.hp).toBeCloseTo(hp - 10); // a broken shield never comes back
  });

  it('antimatter slows, and a wounded triangle runs', () => {
    const game = scripted(TRIANGLE);
    game.togglePlayPause();
    steps(game, 2);
    const enemy = game.enemies[0];
    const speedOver = (n: number) => {
      const x = enemy.x;
      steps(game, n);
      return (enemy.x - x) / (n * STEP);
    };
    expect(speedOver(6)).toBeCloseTo(0.5);
    game.damageEnemy(enemy, 1, 'antimatter');
    expect(speedOver(6)).toBeCloseTo(0.25);
    steps(game, 12);
    game.damageEnemy(enemy, 110, 'plasma');
    expect(enemy.speedUp).toBe(true);
    expect(speedOver(6)).toBeCloseTo(1);
  });

  it('a square heals its neighbours', () => {
    const game = scripted(SQUARE);
    game.togglePlayPause();
    steps(game, 2);
    const enemy = game.enemies[0];
    game.damageEnemy(enemy, 100, 'plasma');
    enemy.nextHeal = game.time;
    steps(game, 2);
    expect(enemy.hp).toBeCloseTo(40 + 56);
  });
});

describe('towers in action', () => {
  it('a triangle fires three piercing lasers when an enemy brushes it', () => {
    const game = scripted(TRIANGLE);
    game.damageType = 'plasma';
    // The hall path runs along y = 4; the tower sits just above it.
    const tower = game.placeTower('triangle', game.grid.at(3, 5))!;
    game.togglePlayPause();
    let fired = 0;
    for (let i = 0; i < 60 * 6 && fired === 0; i++) {
      game.step(STEP);
      fired = game.lasers.length;
    }
    expect(fired).toBe(3);
    expect(game.lasers.map((l) => l.angle).sort((a, b) => a - b)).toEqual([-135, -45, 90]);
    expect(game.lasers[0].damage).toBeCloseTo(12 * 1.1);
    expect(tower.lastShot).toBeCloseTo(game.time);
  });

  it('a circle shoots the first enemy in range', () => {
    const game = scripted(TRIANGLE);
    const tower = game.placeTower('circle', game.grid.at(3, 5))!;
    game.togglePlayPause();
    let enemy = null;
    for (let i = 0; i < 60 * 8 && game.bullets.length === 0; i++) game.step(STEP);
    expect(game.bullets.length).toBe(1);
    enemy = game.bullets[0].target!;
    expect(tower.targets[0]).toBe(enemy);
    steps(game, 20);
    expect(enemy.hp).toBeCloseTo(140 - 15 * 0.75);
    expect(enemy.flash).not.toBeNull();
  });

  it('an ion square charges up and discharges on a long press', () => {
    const game = scripted(TRIANGLE);
    game.damageType = 'ion';
    const tower = game.placeTower('square', game.grid.at(3, 5))!;
    game.togglePlayPause();
    for (let i = 0; i < 60 * 8 && tower.charge === 0; i++) game.step(STEP);
    expect(tower.attacking).toBe(true);
    steps(game, 30);
    expect(tower.charge).toBeGreaterThan(0);
    expect(tower.charge).toBeLessThanOrEqual(game.maxCharge(tower));
    const enemy = tower.targets[0];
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
