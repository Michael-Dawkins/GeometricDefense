import upgradesJson from '../data/upgrades.json';
import type { BoosterKind, DamageType, TowerType } from '../sim/types';
import type { SaveStore } from './save';

export type UpgradeName = 'TowerSquare' | 'TowerTriangle' | 'IonCharge' | 'Plasma' | 'Funding' | 'Bastion';

export interface Upgrade {
  name: UpgradeName;
  cost: number;
  bought: boolean;
}

export const UPGRADE_LABELS: Record<UpgradeName, string> = {
  TowerSquare: 'Square tower',
  TowerTriangle: 'Triangle tower',
  IonCharge: 'Ion charge',
  Plasma: 'Plasma',
  Funding: 'Funding',
  Bastion: 'Bastion',
};

export const UPGRADE_HINTS: Record<UpgradeName, string> = {
  TowerSquare: 'Burns every enemy around it',
  TowerTriangle: 'Aims, then fires three piercing lasers',
  IonCharge: 'Towers store energy: hold one to release it',
  Plasma: 'Hits harder and boosts the towers it touches',
  Funding: 'Start every game with 150 more',
  Bastion: 'Start every game with 5 more lives',
};

export interface MapRecord {
  stars: number;
  score: number;
}

export interface Reward {
  points: number;
  /** A booster tile sometimes comes on top of the points. */
  booster: BoosterKind | null;
  firstBooster: boolean;
  stars: number;
  newBest: boolean;
}

const KEYS = {
  upgrades: 'upgrades',
  upgradeMoney: 'upgradeMoney',
  rangeBoosters: 'maxRangeBoosters',
  damageBoosters: 'maxDamageBoosters',
  lastMap: 'lastMap',
  sound: 'soundEnabled',
  music: 'musicEnabled',
  records: 'records',
};

const POINTS_PER_WIN = 10;
const POINTS_PER_STAR = 5;
const BASE_LIVES = 10;
const BASE_MONEY = 600;

/** Everything that survives between games: unlocks, points, boosters, settings. */
export class Progress {
  upgrades: Upgrade[] = [];
  upgradeMoney = 0;
  boosters: Record<BoosterKind, number> = { damage: 0, range: 0 };
  lastMap = 'flappy';
  soundEnabled = true;
  musicEnabled = true;
  records: Record<string, MapRecord> = {};

  private readonly listeners: (() => void)[] = [];

  constructor(
    private readonly store: SaveStore,
    private readonly random: () => number = Math.random,
  ) {
    this.load();
  }

  onChange(listener: () => void): void {
    this.listeners.push(listener);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  private load(): void {
    const bought = new Set<string>(this.readJson<string[]>(KEYS.upgrades, []));
    this.upgrades = upgradesJson.upgrades.map((u) => ({
      name: u.upgradeName as UpgradeName,
      cost: u.upgradeCost,
      bought: bought.has(u.upgradeName),
    }));
    this.upgradeMoney = this.readJson<number>(KEYS.upgradeMoney, 0);
    this.boosters = {
      damage: this.readJson<number>(KEYS.damageBoosters, 0),
      range: this.readJson<number>(KEYS.rangeBoosters, 0),
    };
    this.lastMap = this.readJson<string>(KEYS.lastMap, 'flappy');
    this.soundEnabled = this.readJson<boolean>(KEYS.sound, true);
    this.musicEnabled = this.readJson<boolean>(KEYS.music, true);
    this.records = this.readJson<Record<string, MapRecord>>(KEYS.records, {});
  }

  /** What the player starts a game with. */
  gameSetup(): { boosters: Record<BoosterKind, number>; lives: number; money: number } {
    return {
      boosters: { ...this.boosters },
      lives: BASE_LIVES + (this.has('Bastion') ? 5 : 0),
      money: BASE_MONEY + (this.has('Funding') ? 150 : 0),
    };
  }

  stars(mapId: string): number {
    return this.records[mapId]?.stars ?? 0;
  }

  /** A map opens once the one before it has been won. */
  mapUnlocked(mapIds: string[], index: number): boolean {
    return index === 0 || this.stars(mapIds[index - 1]) > 0;
  }

  private readJson<T>(key: string, fallback: T): T {
    const raw = this.store.get(key);
    if (raw === null) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private write(key: string, value: unknown): void {
    this.store.set(key, JSON.stringify(value));
  }

  has(name: UpgradeName): boolean {
    return this.upgrades.some((u) => u.name === name && u.bought);
  }

  towerUnlocked(type: TowerType): boolean {
    if (type === 'square') return this.has('TowerSquare');
    if (type === 'triangle') return this.has('TowerTriangle');
    return true;
  }

  /** Antimatter, then ion charge and plasma when they are unlocked. */
  nextDamageType(current: DamageType): DamageType {
    switch (current) {
      case 'antimatter':
        if (this.has('IonCharge')) return 'ion';
        return this.has('Plasma') ? 'plasma' : 'antimatter';
      case 'ion':
        return this.has('Plasma') ? 'plasma' : 'antimatter';
      case 'plasma':
        return 'antimatter';
    }
  }

  buy(name: UpgradeName): boolean {
    const upgrade = this.upgrades.find((u) => u.name === name);
    if (!upgrade || upgrade.bought || upgrade.cost > this.upgradeMoney) return false;
    this.upgradeMoney -= upgrade.cost;
    upgrade.bought = true;
    this.write(KEYS.upgradeMoney, this.upgradeMoney);
    this.write(
      KEYS.upgrades,
      this.upgrades.filter((u) => u.bought).map((u) => u.name),
    );
    this.changed();
    return true;
  }

  /** A victory gives upgrade points (more with more stars) and, half of the time, a booster tile. */
  winReward(mapId: string, stars: number, score: number): Reward {
    const points = POINTS_PER_WIN + POINTS_PER_STAR * stars;
    this.upgradeMoney += points;
    this.write(KEYS.upgradeMoney, this.upgradeMoney);

    const previous = this.records[mapId];
    const newBest = !previous || score > previous.score;
    this.records[mapId] = {
      stars: Math.max(stars, previous?.stars ?? 0),
      score: Math.max(score, previous?.score ?? 0),
    };
    this.write(KEYS.records, this.records);

    let booster: BoosterKind | null = null;
    let firstBooster = false;
    if (this.random() > 0.5) {
      booster = this.random() > 0.5 ? 'damage' : 'range';
      firstBooster = this.boosters[booster] === 0;
      this.boosters[booster]++;
      this.write(booster === 'damage' ? KEYS.damageBoosters : KEYS.rangeBoosters, this.boosters[booster]);
    }
    this.changed();
    return { points, booster, firstBooster, stars, newBest };
  }

  setLastMap(id: string): void {
    this.lastMap = id;
    this.write(KEYS.lastMap, id);
  }

  toggleSound(): void {
    this.soundEnabled = !this.soundEnabled;
    this.write(KEYS.sound, this.soundEnabled);
    this.changed();
  }

  toggleMusic(): void {
    this.musicEnabled = !this.musicEnabled;
    this.write(KEYS.music, this.musicEnabled);
    this.changed();
  }

  /** "For real, reset everything": unlocks, points, boosters, records and last map. */
  reset(): void {
    for (const key of [
      KEYS.upgrades,
      KEYS.upgradeMoney,
      KEYS.rangeBoosters,
      KEYS.damageBoosters,
      KEYS.lastMap,
      KEYS.records,
    ]) {
      this.store.remove(key);
    }
    this.load();
    this.changed();
  }
}
