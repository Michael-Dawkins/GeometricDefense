import upgradesJson from '../data/upgrades.json';
import type { BoosterKind, DamageType, TowerType } from '../sim/types';
import type { SaveStore } from './save';

export type UpgradeName = 'TowerSquare' | 'TowerTriangle' | 'IonCharge' | 'Plasma';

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
};

export type Reward =
  | { kind: 'points'; amount: number }
  | { kind: 'booster'; booster: BoosterKind; first: boolean };

const KEYS = {
  upgrades: 'upgrades',
  upgradeMoney: 'upgradeMoney',
  rangeBoosters: 'maxRangeBoosters',
  damageBoosters: 'maxDamageBoosters',
  lastMap: 'lastMap',
  sound: 'soundEnabled',
};

const POINTS_PER_WIN = 15;

/** Everything that survives between games: unlocks, points, boosters, settings. */
export class Progress {
  upgrades: Upgrade[] = [];
  upgradeMoney = 0;
  boosters: Record<BoosterKind, number> = { damage: 0, range: 0 };
  lastMap = 'flappy';
  soundEnabled = true;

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

  /**
   * A victory always gives upgrade points. Half of the time the player is
   * told about them; otherwise a booster tile comes on top, as in the original.
   */
  winReward(): Reward {
    this.upgradeMoney += POINTS_PER_WIN;
    this.write(KEYS.upgradeMoney, this.upgradeMoney);
    let reward: Reward;
    if (this.random() > 0.5) {
      reward = { kind: 'points', amount: POINTS_PER_WIN };
    } else {
      const booster: BoosterKind = this.random() > 0.5 ? 'damage' : 'range';
      const first = this.boosters[booster] === 0;
      this.boosters[booster]++;
      this.write(booster === 'damage' ? KEYS.damageBoosters : KEYS.rangeBoosters, this.boosters[booster]);
      reward = { kind: 'booster', booster, first };
    }
    this.changed();
    return reward;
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

  /** "For real, reset everything": unlocks, points, boosters and last map. */
  reset(): void {
    for (const key of [KEYS.upgrades, KEYS.upgradeMoney, KEYS.rangeBoosters, KEYS.damageBoosters, KEYS.lastMap]) {
      this.store.remove(key);
    }
    this.load();
    this.changed();
  }
}
