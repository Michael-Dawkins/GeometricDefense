import type { AbilityId, DamageType, EnemyType, Evolution, TowerType } from './types';

// The numbers started from the original Unity project (Values.cs, the prefabs
// and the main scene) and were then rebalanced for the web version.

export interface TowerLevelStats {
  damage: number;
  cellRange: number;
  shootingRate: number;
}

export const TOWER_LEVELS: Record<TowerType, TowerLevelStats[]> = {
  circle: [
    { damage: 15, cellRange: 1, shootingRate: 1 },
    { damage: 30, cellRange: 1.3, shootingRate: 1.5 },
    { damage: 60, cellRange: 1.6, shootingRate: 2.2 },
    { damage: 120, cellRange: 2, shootingRate: 2.5 },
  ],
  square: [
    { damage: 8, cellRange: 1, shootingRate: 0 },
    { damage: 16, cellRange: 1, shootingRate: 0 },
    { damage: 28, cellRange: 1, shootingRate: 0 },
    { damage: 60, cellRange: 1, shootingRate: 0 },
  ],
  // A triangle turns towards its target and fires three piercing lasers.
  triangle: [
    { damage: 14, cellRange: 1.2, shootingRate: 1 },
    { damage: 26, cellRange: 1.3, shootingRate: 1.25 },
    { damage: 46, cellRange: 1.4, shootingRate: 1.6 },
    { damage: 90, cellRange: 1.6, shootingRate: 2 },
  ],
};

export const MAX_TOWER_LEVEL = 4;

export const TOWER_COST: Record<TowerType, number> = { circle: 50, square: 100, triangle: 100 };
export const TOWER_UPGRADE_COST: Record<TowerType, number> = { circle: 100, square: 60, triangle: 60 };

/** Damage bonus of each damage type, in percent. */
export const DAMAGE_TYPE_BONUS: Record<DamageType, number> = { antimatter: -25, ion: 0, plasma: 10 };

export const DAMAGE_BOOSTER_BONUS = 50;
export const RANGE_BOOSTER_BONUS = 1;
export const PLASMA_BOOST = 10;
export const PLASMA_BOOST_PER_LEVEL = 3;

export const TOWER_SCALE = 0.9;

export const BASE_MONEY = 600;
export const BASE_LIVES = 10;

export const SPAWN = {
  everySeconds: 1.7,
  /** Enemies come a little faster with every wave. */
  fasterPerWave: 0.06,
  waves: 10,
  firstWaveSize: 10,
  addedPerWave: 2,
  hpMultiplier: 1.34,
  baseLife: 100,
  bossChance: 0.05,
  bossHpMultiplier: 2.5,
  bossSpeedDivider: 1.5,
  bossScaleMultiplier: 1.3,
  /** Seconds between the last spawn of a wave and the automatic next wave. */
  countdown: 18,
  /** A giant closes these waves. */
  megaWaves: [5, 10],
  megaHpMultiplier: 11,
  megaSpeedDivider: 1.9,
  megaScaleMultiplier: 2.5,
  megaLives: 5,
  eliteFromWave: 2,
};

/** How enemy kinds differ from the plain ones. `from` is the first wave they appear in. */
export const ENEMY_KINDS: Record<EnemyType, { weight: number; hp: number; speed: number; scale: number }> = {
  triangle: { weight: 3, hp: 1, speed: 1, scale: 1 },
  square: { weight: 2, hp: 1, speed: 1, scale: 1 },
  circle: { weight: 2.5, hp: 1, speed: 1, scale: 1 },
  // Splits into two fast shards.
  diamond: { weight: 2, hp: 0.9, speed: 1.1, scale: 1 },
  // Heavy and impossible to slow down.
  hexagon: { weight: 1.6, hp: 2.3, speed: 0.72, scale: 1.2 },
  // Shields the enemies around it.
  pentagon: { weight: 1, hp: 1.5, speed: 0.85, scale: 1.1 },
  // Flies straight to the base.
  wisp: { weight: 1.8, hp: 0.55, speed: 1.25, scale: 0.85 },
};

export const WARDEN = { radius: 0.75, reduction: 0.5 };

export const FINAL_BOSS = {
  hpMultiplier: 14,
  speed: 0.15,
  scale: 0.95,
  phases: [0.66, 0.33],
  phaseShards: 8,
  phaseInvulnerable: 2.5,
  phaseSpeedUp: 1.25,
  jamEvery: 7,
  jamTime: 3.5,
  jamRange: 1.6,
};

export const COMBO = { perKill: 0.03, max: 20, milestones: [5, 10, 20] };

export const ABILITIES: Record<AbilityId, { cooldown: number; duration: number }> = {
  overclock: { cooldown: 45, duration: 6 },
  stasis: { cooldown: 60, duration: 3 },
  lance: { cooldown: 40, duration: 0.6 },
  aegis: { cooldown: 90, duration: 8 },
};
export const OVERCLOCK_RATE = 2;
export const LANCE = { radius: 0.95, damage: 2.4 };
export const MARK = { bonus: 0.15, time: 2 };

export const EVOLVE_LEVEL = 5;
export const EVOLVE_COST: Record<TowerType, number> = { circle: 420, square: 360, triangle: 360 };
export const EVOLUTIONS: Record<TowerType, [Evolution, Evolution]> = {
  circle: ['sniper', 'gatling'],
  square: ['inferno', 'quake'],
  triangle: ['prism', 'railgun'],
};
/** How each evolution bends the level-4 statistics. */
export const EVOLUTION_STATS: Record<Evolution, { damage: number; rate: number; range: number }> = {
  sniper: { damage: 3.2, rate: 0.45, range: 1.3 },
  gatling: { damage: 0.62, rate: 2.4, range: 0 },
  inferno: { damage: 1.1, rate: 1, range: 0 },
  quake: { damage: 0.75, rate: 1, range: 0.35 },
  prism: { damage: 0.85, rate: 1, range: 0.2 },
  railgun: { damage: 4.2, rate: 0.8, range: 0.6 },
};
export const INFERNO = { ramp: 3, time: 3 };
export const QUAKE = { every: 1.6, stun: 0.4, burst: 1.3 };

export const SHARD = { count: 2, hp: 0.35, speed: 1.45, scale: 0.62 };

/** Bonus for towers that touch both other shapes, in percent. */
export const TRINITY_BONUS = 20;
/** Share of a neighbour's damage that also charges an adjacent ion tower. */
export const ION_LINK_SHARE = 0.5;

export const ENEMY = {
  speed: 0.5,
  scale: 0.3,
  /** Side of the collision box, before scale. */
  box: 0.4,
  slowRatio: 0.5,
  slowTime: 0.2,
  speedUpRatio: 2,
  speedUpThreshold: 0.25,
  shieldRatio: 0.25,
  shieldRechargeTime: 3,
  healMin: 4,
  healMax: 25,
  healPercent: 40,
  healSpinTime: 0.7,
};

export const BULLET = { speed: 5, scale: 0.8, box: 0.2 };
export const ION_BULLET = { speed: 3, scale: 2, box: 0.2, damageMultiplier: 2 };
export const LASER = { speed: 5, scaleX: 36.15, scaleY: 1.95, damageMultiplier: 1 };
export const ION_LASER = { speed: 2.5, scaleX: 1500, scaleY: 4, damageMultiplier: 1.2 };
/** Laser collision box in sprite units (the sprite is 0.01 x 0.16 units). */
export const LASER_BOX = { length: 0.01, width: 0.08 };
export const ION_SQUARE_MULTIPLIER = 1.5;

export const ION = {
  /** Seconds of continuous fire needed to fill the charge. */
  timeForMaxCharge: 15,
  longPressDelay: 0.15,
  timeToShrink: 1,
};
