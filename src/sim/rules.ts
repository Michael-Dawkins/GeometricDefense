import type { AbilityId, BoosterKind, EnemyType, TowerType } from './types';

/** What a mission asks of the simulation. */
export interface MissionRules {
  waves: number;
  /** Survival mode: waves never end. */
  endless: boolean;
  /** Multiplies enemy life. */
  difficulty: number;
  /** First wave in which each enemy kind appears; absent kinds never come. */
  kinds: Partial<Record<EnemyType, number>>;
  /** Waves closed by a giant. */
  megaWaves: number[];
  /** The last wave ends with Meridian herself. */
  finalBoss: boolean;
  waveSize: { first: number; added: number };
  /** Abilities the player may use in this mission. */
  abilities: AbilityId[];
  /** Mission twists. */
  enemySpeed: number;
  bounty: number;
  towerRange: number;
}

/** Permanent boosts bought in the Lab. */
export interface Perks {
  damage: Record<TowerType, number>;
  range: Record<TowerType, number>;
  /** Added to the plasma link bonus, in percent. */
  plasmaLink: number;
  /** Added to the trinity bonus, in percent. */
  trinity: number;
  ionCharge: number;
  /** How much antimatter slows: enemy speed is multiplied by this. */
  slow: number;
  abilityCooldown: number;
  abilityPower: number;
  bounty: number;
  sellRatio: number;
  earlyBonus: number;
  comboWindow: number;
}

export interface GameSetup {
  boosters: Record<BoosterKind, number>;
  lives: number;
  money: number;
  rules: MissionRules;
  perks: Perks;
}

export function defaultPerks(): Perks {
  return {
    damage: { circle: 1, square: 1, triangle: 1 },
    range: { circle: 1, square: 1, triangle: 1 },
    plasmaLink: 0,
    trinity: 0,
    ionCharge: 1,
    slow: 0.5,
    abilityCooldown: 1,
    abilityPower: 1,
    bounty: 1,
    sellRatio: 0.5,
    earlyBonus: 1,
    comboWindow: 1.6,
  };
}

export function defaultRules(): MissionRules {
  return {
    waves: 10,
    endless: false,
    difficulty: 1,
    kinds: { triangle: 1, square: 1, circle: 2, diamond: 3, hexagon: 5 },
    megaWaves: [5, 10],
    finalBoss: false,
    waveSize: { first: 10, added: 2 },
    abilities: [],
    enemySpeed: 1,
    bounty: 1,
    towerRange: 1,
  };
}

export function defaultSetup(): GameSetup {
  return { boosters: { damage: 0, range: 0 }, lives: 10, money: 600, rules: defaultRules(), perks: defaultPerks() };
}
