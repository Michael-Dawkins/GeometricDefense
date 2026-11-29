import type { DamageType, TowerType } from './types';

// Every number here comes from the original Unity project (Values.cs, the
// prefabs and the main scene).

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
  triangle: [
    { damage: 12, cellRange: 1, shootingRate: 0 },
    { damage: 22, cellRange: 1, shootingRate: 0 },
    { damage: 40, cellRange: 1, shootingRate: 0 },
    { damage: 90, cellRange: 1, shootingRate: 0 },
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
  waves: 7,
  firstWaveSize: 10,
  addedPerWave: 2,
  hpMultiplier: 1.4,
  baseLife: 100,
  bossChance: 0.05,
  bossHpMultiplier: 2.5,
  bossSpeedDivider: 1.5,
  bossScaleMultiplier: 1.3,
};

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
