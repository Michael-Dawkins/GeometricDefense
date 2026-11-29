import { describe, expect, it } from 'vitest';
import { STEP } from '../src/sim/game';
import { arena, seconds, steps } from './helpers';

describe('enemies', () => {
  it('a circle hides behind a shield worth a quarter of its life', () => {
    const game = arena();
    const enemy = game.spawnNow('circle');
    expect(enemy.shield).toBeCloseTo(33.5);
    game.damageEnemy(enemy, 20, 'plasma');
    expect(enemy.hp).toBeCloseTo(134);
    steps(game, 60); // a third of the shield comes back every second
    expect(enemy.shield).toBeCloseTo(13.5 + 33.5 / 3, 1);
    game.damageEnemy(enemy, 50, 'plasma');
    expect(enemy.shieldDestroyed).toBe(true);
    const hp = enemy.hp;
    steps(game, 120);
    game.damageEnemy(enemy, 10, 'plasma');
    expect(enemy.hp).toBeCloseTo(hp - 10);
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
    expect(speedOver(enemy, 6)).toBeCloseTo(1);
    const tank = game.spawnNow('hexagon');
    steps(game, 2);
    game.damageEnemy(tank, 1, 'antimatter');
    expect(speedOver(tank, 6)).toBeCloseTo(0.36);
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
    expect(game.enemies.every((e) => e.shard)).toBe(true);
    for (const shard of [...game.enemies]) game.damageEnemy(shard, 1e6, 'plasma');
    steps(game, 1);
    expect(game.enemies.length).toBe(0);
  });

  it('a warden halves the damage taken by the enemies around it, not its own', () => {
    const game = arena();
    const warden = game.spawnNow('pentagon');
    const friend = game.spawnNow('triangle');
    steps(game, 1);
    expect(friend.guarded).toBe(true);
    expect(warden.guarded).toBe(false);
    game.damageEnemy(friend, 20, 'plasma');
    expect(friend.hp).toBeCloseTo(134 - 10);
    game.damageEnemy(warden, 20, 'plasma');
    expect(warden.hp).toBeCloseTo(134 * 1.5 - 20);
    game.damageEnemy(warden, 1e6, 'plasma');
    steps(game, 1);
    expect(friend.guarded).toBe(false);
  });

  it('a wisp flies straight to the base; squares cannot touch it', () => {
    const game = arena({ map: 'flappy' });
    game.placeTower('square', game.grid.at(1, 4));
    const hunter = game.placeTower('circle', game.grid.at(1, 5))!;
    const wisp = game.spawnNow('wisp');
    seconds(game, 3);
    // It left the route (which goes down and around the first wall) to fly over it.
    expect(wisp.alive).toBe(true);
    expect(wisp.y).toBeGreaterThan(game.grid.centerY(game.grid.start) - 0.01);
    expect(wisp.hp).toBeLessThan(wisp.maxHp); // the circle hit it
    expect(hunter.lastShot).toBeGreaterThan(0);
    const before = wisp.hp;
    game.sellTower(hunter);
    wisp.x = game.grid.centerX(game.grid.at(1, 4)!) + 0.05;
    wisp.y = game.grid.centerY(game.grid.at(1, 4)!) + 0.3;
    seconds(game, 0.5);
    expect(wisp.hp).toBe(before);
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
    expect(game.stats.leaks).toBe(1);
  });
});

describe('the final boss', () => {
  it('sheds shards and quickens at two thirds and one third of her life', () => {
    const game = arena();
    const boss = game.spawnNow('hexagon', { final: true });
    const speed = boss.speed;
    steps(game, 30);
    game.damageEnemy(boss, boss.maxHp * 0.4, 'plasma');
    expect(boss.phase).toBe(1);
    expect(game.enemies.length).toBe(9);
    expect(boss.speed).toBeCloseTo(speed * 1.25);
    // Untouchable while she changes.
    const hp = boss.hp;
    game.damageEnemy(boss, 1000, 'plasma');
    expect(boss.hp).toBe(hp);
    seconds(game, 3);
    game.damageEnemy(boss, boss.maxHp * 0.3, 'plasma');
    expect(boss.phase).toBe(2);
    expect(game.drainEvents().filter((e) => e.type === 'bossPhase').length).toBe(2);
  });

  it('silences the nearest tower, and her fall ends the Red Shift', () => {
    const game = arena({ rules: { waves: 1, finalBoss: true, megaWaves: [], waveSize: { first: 2, added: 0 } } });
    const tower = game.placeTower('circle', game.grid.at(1, 5))!;
    game.startNextWave();
    let jammed = false;
    let won = false;
    for (let i = 0; i < 60 * 60 && !jammed; i++) {
      game.step(STEP);
      for (const e of game.drainEvents()) if (e.type === 'jammed' && e.tower === tower) jammed = true;
    }
    expect(jammed).toBe(true);
    const shots = tower.lastShot;
    seconds(game, 2);
    expect(tower.lastShot).toBe(shots);
    const boss = game.enemies.find((e) => e.final)!;
    expect(boss).toBeDefined();
    game.spawnNow('triangle');
    seconds(game, 3);
    boss.invulnerableUntil = -1;
    game.damageEnemy(boss, 1e9, 'plasma');
    for (let i = 0; i < 10 && !won; i++) {
      game.step(STEP);
      for (const e of game.drainEvents()) if (e.type === 'win') won = true;
    }
    expect(won).toBe(true);
    expect(game.enemies.length).toBe(0);
  });
});

describe('towers in action', () => {
  it('a triangle turns to its target and fires three piercing lasers', () => {
    const game = arena();
    game.damageType = 'plasma';
    const tower = game.placeTower('triangle', game.grid.at(3, 5))!;
    const enemy = game.spawnNow('triangle');
    for (let i = 0; i < 60 * 8 && game.lasers.length === 0; i++) game.step(STEP);
    expect(game.lasers.length).toBe(3);
    const toEnemy = (Math.atan2(enemy.y - tower.y, enemy.x - tower.x) * 180) / Math.PI;
    expect(tower.aim).toBeCloseTo(toEnemy, 0);
    expect(game.lasers[0].damage).toBeCloseTo(14 * 1.1);
    steps(game, 10);
    expect(enemy.hp).toBeCloseTo(134 - 14 * 1.1);
  });

  it('targeting modes choose who gets shot', () => {
    const game = arena();
    const tower = game.placeTower('circle', game.grid.at(5, 5))!;
    const lead = game.spawnNow('triangle');
    seconds(game, 2);
    const tank = game.spawnNow('hexagon');
    // Bring both inside the range by hand.
    lead.x = tower.x + 0.1;
    lead.y = tower.y - 0.4;
    tank.x = tower.x - 0.1;
    tank.y = tower.y - 0.4;
    steps(game, 1);
    expect(game.pickTarget(tower)).toBe(lead);
    game.setTargeting(tower, 'last');
    expect(game.pickTarget(tower)).toBe(tank);
    game.setTargeting(tower, 'strong');
    expect(game.pickTarget(tower)).toBe(tank);
    game.setTargeting(tower, 'weak');
    expect(game.pickTarget(tower)).toBe(lead);
  });

  it('an ion square charges up and discharges on a long press', () => {
    const game = arena();
    game.damageType = 'ion';
    const tower = game.placeTower('square', game.grid.at(3, 5))!;
    const enemy = game.spawnNow('hexagon');
    for (let i = 0; i < 60 * 8 && tower.charge === 0; i++) game.step(STEP);
    steps(game, 30);
    const charge = tower.charge;
    expect(charge).toBeGreaterThan(0);
    game.pressTower(tower);
    steps(game, 6);
    expect(tower.charging).toBe(false);
    game.releaseTower(tower);
    game.pressTower(tower);
    steps(game, 30);
    expect(tower.charging).toBe(true);
    const before = enemy.hp;
    steps(game, 45);
    expect(tower.charge).toBeLessThan(charge);
    expect(enemy.hp).toBeLessThan(before);
  });
});

describe('towers working together', () => {
  it('an antimatter neighbour makes hits slow, an ion neighbour collects charge', () => {
    const game = arena();
    game.damageType = 'plasma';
    const shooter = game.placeTower('circle', game.grid.at(3, 5))!;
    game.damageType = 'antimatter';
    game.placeTower('circle', game.grid.at(3, 6));
    game.damageType = 'ion';
    const battery = game.placeTower('circle', game.grid.at(2, 5))!;
    expect(shooter.slowLink).toBe(true);
    expect(shooter.ionLinks).toEqual([battery]);
    const enemy = game.spawnNow('triangle');
    for (let i = 0; i < 60 * 8 && enemy.slowUntil < 0; i++) game.step(STEP);
    expect(enemy.slowUntil).toBeGreaterThan(0);
    expect(battery.charge).toBeGreaterThan(0);
  });

  it('touching both other shapes gives the trinity bonus', () => {
    const game = arena();
    const circle = game.placeTower('circle', game.grid.at(5, 6))!;
    game.placeTower('square', game.grid.at(4, 6));
    const triangle = game.placeTower('triangle', game.grid.at(6, 6))!;
    expect(circle.trinity).toBe(true);
    expect(triangle.trinity).toBe(false);
    expect(game.towerDamage(circle)).toBeCloseTo(15 * (1 - 0.25 + 0.2));
    expect(game.linkedPairs().length).toBe(2);
    game.sellTower(triangle);
    expect(circle.trinity).toBe(false);
  });
});

describe('evolutions', () => {
  function maxed(game: ReturnType<typeof arena>, type: 'circle' | 'square' | 'triangle', x: number, y: number) {
    game.damageType = 'plasma';
    const tower = game.placeTower(type, game.grid.at(x, y))!;
    while (game.upgradeTower(tower));
    return tower;
  }

  it('needs level 4 and offers two branches per shape', () => {
    const game = arena();
    const tower = game.placeTower('circle', game.grid.at(3, 5))!;
    expect(game.canEvolve(tower)).toBe(false);
    while (game.upgradeTower(tower));
    expect(game.evolutionsFor(tower)).toEqual(['sniper', 'gatling']);
    expect(game.evolveTower(tower, 'prism')).toBe(false);
    expect(game.evolveTower(tower, 'sniper')).toBe(true);
    expect(tower.level).toBe(5);
    expect(tower.targeting).toBe('strong');
    expect(tower.cellRange).toBeCloseTo(3.3);
    expect(game.canEvolve(tower)).toBe(false);
    expect(game.stats.evolutions).toBe(1);
  });

  it('gatling rounds mark their target, which then takes more damage', () => {
    const game = arena();
    const tower = maxed(game, 'circle', 3, 5);
    game.evolveTower(tower, 'gatling');
    const enemy = game.spawnNow('hexagon', { mega: true });
    for (let i = 0; i < 60 * 8 && enemy.markedUntil < 0; i++) game.step(STEP);
    expect(enemy.markedUntil).toBeGreaterThan(game.time);
    const hp = enemy.hp;
    game.damageEnemy(enemy, 100, 'plasma');
    expect(hp - enemy.hp).toBeCloseTo(115);
  });

  it('an inferno burns harder the longer an enemy stays', () => {
    const game = arena();
    const tower = maxed(game, 'square', 3, 5);
    game.evolveTower(tower, 'inferno');
    const enemy = game.spawnNow('hexagon', { mega: true });
    enemy.speed = 0.0001;
    enemy.x = tower.x;
    enemy.y = tower.y - 0.4;
    const lossOver = (time: number) => {
      const hp = enemy.hp;
      seconds(game, time);
      return hp - enemy.hp;
    };
    const early = lossOver(0.5);
    seconds(game, 3);
    const late = lossOver(0.5);
    expect(late / early).toBeGreaterThan(2.2);
  });

  it('a quake stuns what it shakes', () => {
    const game = arena();
    const tower = maxed(game, 'square', 3, 5);
    game.evolveTower(tower, 'quake');
    const enemy = game.spawnNow('hexagon');
    enemy.x = tower.x;
    enemy.y = tower.y - 0.4;
    steps(game, 2);
    expect(enemy.frozenUntil).toBeGreaterThan(game.time);
    expect(game.drainEvents().some((e) => e.type === 'quake')).toBe(true);
    const x = enemy.x;
    steps(game, 10);
    expect(enemy.x).toBe(x);
  });

  it('a prism fires six beams, a railgun one long one', () => {
    const game = arena();
    const prism = maxed(game, 'triangle', 3, 5);
    game.evolveTower(prism, 'prism');
    const rail = maxed(game, 'triangle', 12, 5);
    game.evolveTower(rail, 'railgun');
    const a = game.spawnNow('hexagon', { mega: true });
    a.x = prism.x;
    a.y = prism.y - 0.4;
    steps(game, 2);
    expect(game.lasers.length).toBe(6);
    game.lasers = [];
    a.x = rail.x;
    a.y = rail.y - 0.4;
    for (let i = 0; i < 120 && game.lasers.filter((l) => l.length > 0.9).length === 0; i++) game.step(STEP);
    const beams = game.lasers.filter((l) => l.length > 0.9);
    expect(beams.length).toBe(1);
    expect(beams[0].damage).toBeGreaterThan(300);
  });
});

describe('abilities', () => {
  const all = { abilities: ['overclock', 'stasis', 'lance', 'aegis'] as const };

  it('only work when the mission grants them, and then cool down', () => {
    const none = arena();
    expect(none.useAbility('stasis')).toBe(false);
    const game = arena({ rules: { abilities: ['stasis'] } });
    expect(game.useAbility('overclock')).toBe(false);
    expect(game.useAbility('stasis')).toBe(true);
    expect(game.useAbility('stasis')).toBe(false);
    expect(game.abilityWait('stasis')).toBeCloseTo(60);
    seconds(game, 60.1);
    expect(game.canUseAbility('stasis')).toBe(true);
    expect(game.stats.abilities).toBe(1);
  });

  it('stasis freezes enemies, giants for half as long', () => {
    const game = arena({ rules: { abilities: [...all.abilities] } });
    const enemy = game.spawnNow('triangle');
    const mega = game.spawnNow('hexagon', { mega: true });
    steps(game, 5);
    game.useAbility('stasis');
    const x = enemy.x;
    const mx = mega.x;
    seconds(game, 1.4);
    expect(enemy.x).toBe(x);
    expect(mega.x).toBe(mx);
    seconds(game, 0.4);
    expect(mega.x).toBeGreaterThan(mx);
    expect(enemy.x).toBe(x);
    seconds(game, 1.5);
    expect(enemy.x).toBeGreaterThan(x);
  });

  it('overclock doubles the rate of fire', () => {
    const count = (overclock: boolean) => {
      const game = arena({ rules: { abilities: [...all.abilities] } });
      const tower = game.placeTower('circle', game.grid.at(3, 5))!;
      const enemy = game.spawnNow('hexagon', { mega: true });
      enemy.speed = 0.0001;
      enemy.x = tower.x;
      enemy.y = tower.y - 0.4;
      if (overclock) game.useAbility('overclock');
      let shots = 0;
      let last = tower.lastShot;
      for (let i = 0; i < 60 * 5; i++) {
        game.step(STEP);
        if (tower.lastShot !== last) {
          shots++;
          last = tower.lastShot;
        }
      }
      return shots;
    };
    expect(count(true)).toBeGreaterThanOrEqual(count(false) * 2 - 1);
  });

  it('the lance strikes an area after a short delay', () => {
    const game = arena({ rules: { abilities: [...all.abilities] } });
    const near = game.spawnNow('triangle');
    const far = game.spawnNow('triangle');
    far.x += 3;
    steps(game, 1);
    game.useAbility('lance', near.x, near.y);
    expect(near.alive).toBe(true);
    seconds(game, 0.7);
    expect(near.alive).toBe(false);
    expect(far.alive).toBe(true);
    expect(game.drainEvents().some((e) => e.type === 'lanceImpact')).toBe(true);
  });

  it('the aegis turns away what reaches the base', () => {
    const game = arena({ rules: { abilities: [...all.abilities] } });
    const enemy = game.spawnNow('triangle');
    const goal = game.grid.goal;
    enemy.x = game.grid.centerX(goal) - 0.01;
    enemy.y = game.grid.centerY(goal);
    enemy.pathIndex = game.globalPath.length - 1;
    game.useAbility('aegis');
    steps(game, 10);
    expect(enemy.alive).toBe(false);
    expect(game.lives).toBe(10);
    expect(game.drainEvents().some((e) => e.type === 'aegisBlock')).toBe(true);
  });
});
