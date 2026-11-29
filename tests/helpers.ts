import { mapData } from '../src/data/maps';
import { Game } from '../src/sim/game';
import { type MissionRules, type Perks, defaultPerks, defaultRules } from '../src/sim/rules';
import { STEP } from '../src/sim/game';

export function seeded(seed = 1): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export interface GameOptions {
  map?: string;
  seed?: number;
  rules?: Partial<MissionRules>;
  perks?: Partial<Perks>;
  money?: number;
  lives?: number;
  boosters?: { damage: number; range: number };
}

export function makeGame(options: GameOptions = {}): Game {
  const game = new Game(seeded(options.seed ?? 1));
  game.loadMap(mapData(options.map ?? 'hall'), () => ({
    boosters: options.boosters ?? { damage: 0, range: 0 },
    lives: options.lives ?? 10,
    money: options.money ?? 600,
    rules: { ...defaultRules(), ...options.rules },
    perks: { ...defaultPerks(), ...options.perks },
  }));
  game.drainEvents();
  return game;
}

/** A running game with plenty of money and no wave in progress, to stage fights by hand. */
export function arena(options: GameOptions = {}): Game {
  const game = makeGame({ money: 100000, ...options });
  game.playing = true;
  return game;
}

export function steps(game: Game, count: number): void {
  for (let i = 0; i < count; i++) game.step(STEP);
}

export function seconds(game: Game, time: number): void {
  steps(game, Math.round(time / STEP));
}
