import type { GameStats } from '../sim/game';
import type { MissionRules } from '../sim/rules';
import type { AbilityId, DamageType, EnemyType, TowerType } from '../sim/types';

export type Challenge =
  | { kind: 'maxTowers'; n: number }
  | { kind: 'noSell' }
  | { kind: 'earlyCalls'; n: number }
  | { kind: 'trinity' }
  | { kind: 'abilities'; n: number }
  | { kind: 'discharges'; n: number }
  | { kind: 'underSeconds'; n: number }
  | { kind: 'combo'; n: number }
  | { kind: 'noAbility'; id: AbilityId };

export type Unlock =
  | { kind: 'tower'; id: TowerType }
  | { kind: 'energy'; id: DamageType }
  | { kind: 'ability'; id: AbilityId }
  | { kind: 'targeting' }
  | { kind: 'lab' };

export interface Act {
  id: number;
  name: string;
  place: string;
  /** Art names: campaign backdrop, battle backdrop, music track. */
  map: string;
  battle: string;
  music: string;
  /** CSS accent colour of the act. */
  color: string;
}

export const ACTS: Act[] = [
  { id: 1, name: 'First Light', place: 'The Outskirts', map: 'act1-map', battle: 'act1-battle', music: 'act1', color: '#d85cff' },
  { id: 2, name: 'The Foundry', place: 'Forge district', map: 'act2-map', battle: 'act2-battle', music: 'act2', color: '#ffb347' },
  { id: 3, name: 'The Archive', place: 'Memory stacks', map: 'act3-map', battle: 'act3-battle', music: 'act3', color: '#5aa2ff' },
  { id: 4, name: 'The Heart', place: 'Approach to the Prime', map: 'act4-map', battle: 'act4-battle', music: 'act4', color: '#ff6a6a' },
];

export interface Mission {
  id: string;
  /** 1-based position in the campaign. */
  index: number;
  act: number;
  title: string;
  tagline: string;
  map: string;
  rules: Partial<MissionRules>;
  /** Money at the start, before Lab bonuses. Later missions start richer. */
  money: number;
  challenge: Challenge;
  /** What the player gains when this mission becomes available. */
  unlocks: Unlock[];
  /** Enemy kinds met here for the first time (briefing and codex). */
  newEnemies: EnemyType[];
  /** Cutscene played before the briefing / after the debrief. */
  before?: string;
  after?: string;
  /** Position of the node on the act's backdrop, in percent. */
  node: { x: number; y: number };
}

const BASE: EnemyType[] = ['triangle', 'square', 'circle', 'diamond', 'hexagon', 'pentagon', 'wisp'];
function kinds(spec: Partial<Record<EnemyType, number>>): Partial<Record<EnemyType, number>> {
  const out: Partial<Record<EnemyType, number>> = {};
  for (const kind of BASE) if (spec[kind] !== undefined) out[kind] = spec[kind];
  return out;
}

export const MISSIONS: Mission[] = [
  {
    id: 'm01', index: 1, act: 1, title: 'Threshold', tagline: 'Hold the outer gate.', map: 'flappy',
    rules: { waves: 6, difficulty: 0.85, megaWaves: [], kinds: kinds({ triangle: 1, square: 3 }) },
    money: 600,
    challenge: { kind: 'maxTowers', n: 7 },
    unlocks: [{ kind: 'tower', id: 'circle' }, { kind: 'energy', id: 'antimatter' }],
    newEnemies: ['triangle', 'square'], before: 'intro', node: { x: 18, y: 62 },
  },
  {
    id: 'm02', index: 2, act: 1, title: 'The Long Hall', tagline: 'A straight run to the Prime.', map: 'hall',
    rules: { waves: 7, difficulty: 0.88, megaWaves: [], kinds: kinds({ triangle: 1, square: 1, circle: 2 }) },
    money: 600,
    challenge: { kind: 'noSell' },
    unlocks: [{ kind: 'tower', id: 'square' }],
    newEnemies: ['circle'], node: { x: 46, y: 38 },
  },
  {
    id: 'm03', index: 3, act: 1, title: 'Open Ground', tagline: 'No walls. Build your own.', map: 'field',
    rules: { waves: 8, difficulty: 1.0, megaWaves: [8], kinds: kinds({ triangle: 1, square: 1, circle: 2, diamond: 3 }) },
    money: 600,
    challenge: { kind: 'earlyCalls', n: 4 },
    unlocks: [{ kind: 'lab' }],
    newEnemies: ['diamond'], after: 'act1', node: { x: 78, y: 56 },
  },
  {
    id: 'm04', index: 4, act: 2, title: 'Crosswinds', tagline: 'The forges must not stop.', map: 'zones',
    rules: { waves: 8, difficulty: 1.35, megaWaves: [8], kinds: kinds({ triangle: 1, square: 1, circle: 1, diamond: 3 }) },
    money: 600,
    challenge: { kind: 'trinity' },
    unlocks: [{ kind: 'tower', id: 'triangle' }, { kind: 'energy', id: 'plasma' }],
    newEnemies: [], node: { x: 20, y: 44 },
  },
  {
    id: 'm05', index: 5, act: 2, title: 'Serpent', tagline: 'A long road, and heavy feet on it.', map: 'serpent',
    rules: { waves: 9, difficulty: 1.35, megaWaves: [5, 9], kinds: kinds({ triangle: 1, square: 1, circle: 1, diamond: 2, hexagon: 4 }) },
    money: 650,
    challenge: { kind: 'abilities', n: 3 },
    unlocks: [{ kind: 'ability', id: 'overclock' }],
    newEnemies: ['hexagon'], node: { x: 50, y: 66 },
  },
  {
    id: 'm06', index: 6, act: 2, title: 'Twin Gates', tagline: 'Two breaches. One core.', map: 'gates2',
    rules: { waves: 9, difficulty: 1.55, megaWaves: [9], kinds: kinds({ triangle: 1, square: 1, circle: 1, diamond: 2, hexagon: 4, pentagon: 3 }) },
    money: 650,
    challenge: { kind: 'maxTowers', n: 16 },
    unlocks: [],
    newEnemies: ['pentagon'], after: 'act2', node: { x: 80, y: 40 },
  },
  {
    id: 'm07', index: 7, act: 3, title: 'The Vault', tagline: 'What the Marshal kept sealed.', map: 'fortress',
    rules: { waves: 10, difficulty: 1.4, megaWaves: [5, 10], kinds: kinds({ triangle: 1, square: 1, circle: 1, diamond: 2, hexagon: 3, pentagon: 4 }) },
    money: 700,
    challenge: { kind: 'discharges', n: 5 },
    unlocks: [{ kind: 'energy', id: 'ion' }],
    newEnemies: [], node: { x: 22, y: 60 },
  },
  {
    id: 'm08', index: 8, act: 3, title: 'The Stacks', tagline: 'They no longer need the ground.', map: 'stacks',
    rules: { waves: 10, difficulty: 1.5, megaWaves: [10], kinds: kinds({ triangle: 1, square: 1, circle: 1, diamond: 2, hexagon: 4, pentagon: 5, wisp: 2 }) },
    money: 700,
    challenge: { kind: 'noSell' },
    unlocks: [{ kind: 'ability', id: 'stasis' }],
    newEnemies: ['wisp'], node: { x: 50, y: 36 },
  },
  {
    id: 'm09', index: 9, act: 3, title: 'Diamond Mind', tagline: 'Know what you are aiming at.', map: 'diamond',
    rules: { waves: 10, difficulty: 1.65, megaWaves: [5, 10], kinds: kinds({ triangle: 1, square: 1, circle: 1, diamond: 1, hexagon: 3, pentagon: 4 }) },
    money: 700,
    challenge: { kind: 'underSeconds', n: 540 },
    unlocks: [{ kind: 'targeting' }],
    newEnemies: [], after: 'act3', node: { x: 78, y: 62 },
  },
  {
    id: 'm10', index: 10, act: 4, title: 'Causeway', tagline: 'Orders are orders. Mostly.', map: 'causeway',
    rules: { waves: 10, difficulty: 2.0, megaWaves: [5, 10], kinds: kinds({ triangle: 1, square: 1, circle: 1, diamond: 1, hexagon: 2, pentagon: 3, wisp: 4 }) },
    money: 800,
    challenge: { kind: 'combo', n: 25 },
    unlocks: [{ kind: 'ability', id: 'lance' }],
    newEnemies: [], node: { x: 18, y: 50 },
  },
  {
    id: 'm11', index: 11, act: 4, title: 'The Dim', tagline: 'Four hundred thousand people in the dark.', map: 'dim',
    rules: { waves: 11, difficulty: 1.5, megaWaves: [6, 11], kinds: kinds({ triangle: 1, square: 1, circle: 1, diamond: 1, hexagon: 2, pentagon: 3, wisp: 2 }) },
    money: 850,
    challenge: { kind: 'maxTowers', n: 18 },
    unlocks: [{ kind: 'ability', id: 'aegis' }],
    newEnemies: [], after: 'act4', node: { x: 48, y: 68 },
  },
  {
    id: 'm12', index: 12, act: 4, title: 'Prime', tagline: 'She is waiting.', map: 'prime',
    rules: { waves: 12, difficulty: 1.2, megaWaves: [6], finalBoss: true, kinds: kinds({ triangle: 1, square: 1, circle: 1, diamond: 1, hexagon: 2, pentagon: 3, wisp: 2 }) },
    money: 900,
    challenge: { kind: 'noAbility', id: 'aegis' },
    unlocks: [],
    newEnemies: [], node: { x: 80, y: 34 },
  },
];

export function mission(id: string): Mission {
  const found = MISSIONS.find((m) => m.id === id);
  if (!found) throw new Error(`Unknown mission ${id}`);
  return found;
}

export function actOf(m: Mission): Act {
  return ACTS[m.act - 1];
}

export function challengeText(c: Challenge): string {
  switch (c.kind) {
    case 'maxTowers':
      return `Never have more than ${c.n} towers`;
    case 'noSell':
      return 'Sell nothing';
    case 'earlyCalls':
      return `Call ${c.n} waves early`;
    case 'trinity':
      return 'Form a trinity (one tower touching both other shapes)';
    case 'abilities':
      return `Use abilities ${c.n} times`;
    case 'discharges':
      return `Release ${c.n} ion charges`;
    case 'underSeconds':
      return `Win in under ${Math.round(c.n / 60)} minutes`;
    case 'combo':
      return `Reach a ${c.n} kill combo`;
    case 'noAbility':
      return `Win without ${c.id.toUpperCase()}`;
  }
}

export function challengeMet(c: Challenge, stats: GameStats, seconds: number): boolean {
  switch (c.kind) {
    case 'maxTowers':
      return stats.peakTowers <= c.n;
    case 'noSell':
      return stats.sold === 0;
    case 'earlyCalls':
      return stats.earlyCalls >= c.n;
    case 'trinity':
      return stats.trinity;
    case 'abilities':
      return stats.abilities >= c.n;
    case 'discharges':
      return stats.discharges >= c.n;
    case 'underSeconds':
      return seconds < c.n;
    case 'combo':
      return stats.bestCombo >= c.n;
    case 'noAbility':
      return stats.used[c.id] === 0;
  }
}

/** Everything the player has been given by the story up to and including a mission. */
export function storyUnlocks(index: number): {
  towers: TowerType[];
  energies: DamageType[];
  abilities: AbilityId[];
  targeting: boolean;
  lab: boolean;
} {
  const out = { towers: [] as TowerType[], energies: [] as DamageType[], abilities: [] as AbilityId[], targeting: false, lab: false };
  for (const m of MISSIONS) {
    if (m.index > index) break;
    for (const u of m.unlocks) {
      if (u.kind === 'tower') out.towers.push(u.id);
      else if (u.kind === 'energy') out.energies.push(u.id);
      else if (u.kind === 'ability') out.abilities.push(u.id);
      else if (u.kind === 'targeting') out.targeting = true;
      else out.lab = true;
    }
  }
  return out;
}
