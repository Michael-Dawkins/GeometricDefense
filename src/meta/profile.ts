import type { GameStats } from '../sim/game';
import { type GameSetup, defaultPerks, defaultRules } from '../sim/rules';
import type { AbilityId, BoosterKind, DamageType, TowerType } from '../sim/types';
import { MISSIONS, type Mission, challengeMet, storyUnlocks } from '../story/campaign';
import { LAB, applyLab, labNode } from './lab';
import type { SaveStore } from './save';

export interface Medals {
  victory: boolean;
  flawless: boolean;
  challenge: boolean;
}

export interface MissionRecord {
  medals: Medals;
  score: number;
  plays: number;
}

export interface Settings {
  music: number;
  sound: number;
  voice: number;
  /** Lighter visual effects for slow devices. */
  reducedEffects: boolean;
}

interface ProfileData {
  version: 3;
  missions: Record<string, MissionRecord>;
  shards: number;
  lab: string[];
  boosters: Record<BoosterKind, number>;
  seen: string[];
  ending: 'sever' | 'merge' | null;
  settings: Settings;
  lastMission: string;
  survival: Record<string, number>;
}

export interface MissionOutcome {
  medals: Medals;
  /** Medals earned for the first time by this game. */
  fresh: Medals;
  shards: number;
  booster: BoosterKind | null;
  newBest: boolean;
  /** Missions, Lab or story items opened by this victory. */
  unlockedNext: Mission | null;
}

const KEY = 'profile-v3';
export const SHARDS = { victory: 10, flawless: 5, challenge: 5 };
const BASE_LIVES = 10;

function fresh(): ProfileData {
  return {
    version: 3,
    missions: {},
    shards: 0,
    lab: [],
    boosters: { damage: 0, range: 0 },
    seen: [],
    ending: null,
    settings: { music: 0.7, sound: 0.8, voice: 1, reducedEffects: false },
    lastMission: 'm01',
    survival: {},
  };
}

/** Everything that survives between games: campaign progress, shards, Lab, settings. */
export class Profile {
  private data: ProfileData = fresh();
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

  private load(): void {
    const raw = this.store.get(KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Partial<ProfileData>;
      if (parsed.version === 3) this.data = { ...fresh(), ...parsed, settings: { ...fresh().settings, ...parsed.settings } };
    } catch {
      // A damaged save starts a new game rather than crashing.
    }
  }

  private save(): void {
    this.store.set(KEY, JSON.stringify(this.data));
    for (const listener of this.listeners) listener();
  }

  // --------------------------------------------------------------- campaign

  get started(): boolean {
    return Object.keys(this.data.missions).length > 0 || this.data.seen.length > 0;
  }

  record(id: string): MissionRecord | null {
    return this.data.missions[id] ?? null;
  }

  won(id: string): boolean {
    return this.data.missions[id]?.medals.victory ?? false;
  }

  /** Number of missions won, in campaign order (stops at the first one not won). */
  get progress(): number {
    let n = 0;
    while (n < MISSIONS.length && this.won(MISSIONS[n].id)) n++;
    return n;
  }

  unlocked(mission: Mission): boolean {
    return mission.index <= this.progress + 1;
  }

  get campaignDone(): boolean {
    return this.progress === MISSIONS.length;
  }

  /** The mission the "Continue" button leads to. */
  get nextMission(): Mission {
    return MISSIONS[Math.min(this.progress, MISSIONS.length - 1)];
  }

  get lastMission(): string {
    return this.data.lastMission;
  }

  setLastMission(id: string): void {
    this.data.lastMission = id;
    this.save();
  }

  get medalCount(): number {
    return Object.values(this.data.missions).reduce(
      (sum, r) => sum + Number(r.medals.victory) + Number(r.medals.flawless) + Number(r.medals.challenge),
      0,
    );
  }

  hasSeen(id: string): boolean {
    return this.data.seen.includes(id);
  }

  markSeen(id: string): void {
    if (this.hasSeen(id)) return;
    this.data.seen.push(id);
    this.save();
  }

  get ending(): 'sever' | 'merge' | null {
    return this.data.ending;
  }

  chooseEnding(ending: 'sever' | 'merge'): void {
    this.data.ending = ending;
    this.save();
  }

  // ---------------------------------------------------------------- unlocks

  /** What the player may use in a mission: the story's gifts plus the Lab. */
  loadout(mission: Mission): {
    towers: TowerType[];
    energies: DamageType[];
    abilities: AbilityId[];
    targeting: boolean;
    evolutions: TowerType[];
  } {
    // Replaying an old mission uses everything earned since.
    const reach = Math.max(mission.index, this.progress + 1);
    const story = storyUnlocks(Math.min(reach, MISSIONS.length));
    const evolutions = (['circle', 'square', 'triangle'] as TowerType[]).filter((t) => this.owns(`${t}-evolve`));
    return { towers: story.towers, energies: story.energies, abilities: story.abilities, targeting: story.targeting, evolutions };
  }

  get labOpen(): boolean {
    return storyUnlocks(Math.min(this.progress + 1, MISSIONS.length)).lab;
  }

  gameSetup(mission: Mission, endless = false): GameSetup {
    const perks = defaultPerks();
    const bonus = applyLab(new Set(this.data.lab), perks);
    const rules = { ...defaultRules(), ...mission.rules, abilities: this.loadout(mission).abilities, endless };
    return {
      boosters: { ...this.data.boosters },
      lives: BASE_LIVES + bonus.lives,
      money: mission.money + bonus.money,
      rules,
      perks,
    };
  }

  // -------------------------------------------------------------------- lab

  get shards(): number {
    return this.data.shards;
  }

  owns(nodeId: string): boolean {
    return this.data.lab.includes(nodeId);
  }

  /** Why a node cannot be bought, or null when it can. */
  labBlocker(nodeId: string): string | null {
    const node = labNode(nodeId);
    if (this.owns(nodeId)) return 'Owned';
    if (node.afterMission && this.progress < node.afterMission) return `Win mission ${node.afterMission} first`;
    if (node.needs && !this.owns(node.needs)) return `Needs ${labNode(node.needs).name}`;
    if (node.cost > this.data.shards) return 'Not enough shards';
    return null;
  }

  buy(nodeId: string): boolean {
    if (this.labBlocker(nodeId) !== null) return false;
    this.data.shards -= labNode(nodeId).cost;
    this.data.lab.push(nodeId);
    this.save();
    return true;
  }

  get labOwnedCount(): number {
    return this.data.lab.filter((id) => LAB.some((n) => n.id === id)).length;
  }

  // ---------------------------------------------------------------- results

  /** Records a victory and returns what it earned. */
  completeMission(mission: Mission, stats: GameStats, lives: number, maxLives: number, seconds: number, score: number): MissionOutcome {
    const previous = this.data.missions[mission.id];
    const before: Medals = previous?.medals ?? { victory: false, flawless: false, challenge: false };
    const now: Medals = {
      victory: true,
      flawless: lives >= maxLives,
      challenge: challengeMet(mission.challenge, stats, seconds),
    };
    const medals: Medals = {
      victory: true,
      flawless: before.flawless || now.flawless,
      challenge: before.challenge || now.challenge,
    };
    const gained: Medals = {
      victory: !before.victory,
      flawless: now.flawless && !before.flawless,
      challenge: now.challenge && !before.challenge,
    };
    const shards =
      Number(gained.victory) * SHARDS.victory + Number(gained.flawless) * SHARDS.flawless + Number(gained.challenge) * SHARDS.challenge;
    const wasProgress = this.progress;
    this.data.shards += shards;
    this.data.missions[mission.id] = {
      medals,
      score: Math.max(score, previous?.score ?? 0),
      plays: (previous?.plays ?? 0) + 1,
    };
    // A first victory brings a booster tile half of the time.
    let booster: BoosterKind | null = null;
    if (gained.victory && this.random() < 0.5) {
      booster = this.random() < 0.5 ? 'damage' : 'range';
      this.data.boosters[booster]++;
    }
    this.save();
    const next = this.progress > wasProgress && this.progress < MISSIONS.length ? MISSIONS[this.progress] : null;
    return { medals: now, fresh: gained, shards, booster, newBest: !previous || score > previous.score, unlockedNext: next };
  }

  recordDefeat(mission: Mission): void {
    const previous = this.data.missions[mission.id];
    if (previous) previous.plays++;
    this.save();
  }

  survivalBest(mapId: string): number {
    return this.data.survival[mapId] ?? 0;
  }

  recordSurvival(mapId: string, wave: number): boolean {
    if (wave <= this.survivalBest(mapId)) return false;
    this.data.survival[mapId] = wave;
    this.save();
    return true;
  }

  get boosters(): Record<BoosterKind, number> {
    return this.data.boosters;
  }

  // --------------------------------------------------------------- settings

  get settings(): Settings {
    return this.data.settings;
  }

  updateSettings(patch: Partial<Settings>): void {
    this.data.settings = { ...this.data.settings, ...patch };
    this.save();
  }

  /** Erases everything except the settings. */
  reset(): void {
    const settings = this.data.settings;
    this.data = { ...fresh(), settings };
    this.save();
  }

  /** The whole profile as JSON, for the server-side copy. */
  export(): string {
    return JSON.stringify(this.data);
  }

  /** Replaces the profile with an exported one. Returns false when it is not a valid save. */
  import(json: string): boolean {
    try {
      const parsed = JSON.parse(json) as Partial<ProfileData>;
      if (parsed.version !== 3 || typeof parsed.missions !== 'object' || parsed.missions === null) return false;
      this.data = { ...fresh(), ...parsed, settings: { ...fresh().settings, ...parsed.settings } };
      this.save();
      return true;
    } catch {
      return false;
    }
  }
}
