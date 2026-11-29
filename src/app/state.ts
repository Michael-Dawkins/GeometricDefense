import { signal } from '@preact/signals';
import type { AudioManager } from '../audio/audio';
import type { MissionOutcome, Profile } from '../meta/profile';
import type { ServerSync } from '../meta/sync';
import { type Mission, actOf, mission } from '../story/campaign';
import type { Who } from '../story/cast';
import type { Battle, BattleResult } from './battle';

export type Screen =
  | { name: 'title' }
  | { name: 'cutscene'; id: string; next: Screen }
  | { name: 'campaign'; act?: number }
  | { name: 'briefing'; missionId: string }
  | { name: 'battle'; missionId: string; endless: boolean }
  | { name: 'debrief'; result: BattleResult; outcome: MissionOutcome | null; survivalBest: boolean }
  | { name: 'choice' }
  | { name: 'credits' }
  | { name: 'lab' }
  | { name: 'codex' };

export const screen = signal<Screen>({ name: 'title' });
export const settingsOpen = signal(false);
/** Bumped whenever the profile changes, so screens re-read it. */
export const profileVersion = signal(0);

export interface App {
  profile: Profile;
  audio: AudioManager;
  battle: Battle;
  sync: ServerSync;
}

let services: App | null = null;

export function app(): App {
  if (!services) throw new Error('The game is not started yet');
  return services;
}

export function initApp(instance: App): void {
  services = instance;
  instance.profile.onChange(() => {
    profileVersion.value++;
    applySettings();
  });
  applySettings();
  instance.battle.onFinish = finishBattle;
  instance.audio.music('title');
}

export function applySettings(): void {
  const { profile, audio } = app();
  const { music, sound, voice } = profile.settings;
  audio.setVolumes({ music, sound, voice });
}

const MUSIC: Partial<Record<Screen['name'], string>> = {
  title: 'title',
  campaign: 'map',
  briefing: 'map',
  lab: 'map',
  codex: 'map',
  choice: 'title',
  credits: 'title',
};

export function go(next: Screen): void {
  const { battle, audio } = app();
  if (next.name !== 'battle') battle.stop();
  audio.stopVoice();
  const track = MUSIC[next.name];
  if (track) audio.music(track);
  if (next.name === 'cutscene') audio.music(next.id === 'sever' || next.id === 'merge' ? 'title' : 'map');
  if (next.name === 'debrief') audio.music(next.result.won ? 'title' : 'map');
  screen.value = next;
}

/** Opens a mission: its opening cutscene the first time, then the briefing. */
export function openMission(m: Mission): void {
  const { profile } = app();
  profile.setLastMission(m.id);
  const briefing: Screen = { name: 'briefing', missionId: m.id };
  if (m.before && !profile.hasSeen(m.before)) {
    profile.markSeen(m.before);
    go({ name: 'cutscene', id: m.before, next: briefing });
  } else {
    go(briefing);
  }
}

export function deploy(m: Mission, endless = false): void {
  const { battle } = app();
  go({ name: 'battle', missionId: m.id, endless });
  battle.start(m, endless);
}

function finishBattle(result: BattleResult): void {
  const { profile } = app();
  let outcome: MissionOutcome | null = null;
  let survivalBest = false;
  if (result.endless) {
    survivalBest = profile.recordSurvival(result.mission.map, result.wave);
  } else if (result.won) {
    outcome = profile.completeMission(result.mission, result.stats, result.lives, result.maxLives, result.seconds, result.score);
  } else {
    profile.recordDefeat(result.mission);
  }
  go({ name: 'debrief', result, outcome, survivalBest });
}

/** Where the player goes after the debrief of a victory. */
export function afterVictory(m: Mission): void {
  const { profile } = app();
  if (m.index === 12) {
    go({ name: 'choice' });
    return;
  }
  const map: Screen = { name: 'campaign', act: actOf(profile.nextMission).id };
  if (m.after && !profile.hasSeen(m.after)) {
    profile.markSeen(m.after);
    go({ name: 'cutscene', id: m.after, next: map });
  } else {
    go(map);
  }
}

export function chooseEnding(ending: 'sever' | 'merge'): void {
  app().profile.chooseEnding(ending);
  go({ name: 'cutscene', id: ending, next: { name: 'credits' } });
}

export interface Taunt {
  who: Who;
  line: string;
}

/** Asks the server for a remark on how the mission was played. Null when it cannot answer. */
export async function fetchTaunt(result: BattleResult): Promise<Taunt | null> {
  const stage = result.mission.index;
  const who: Who = stage >= 3 ? 'meridian' : result.won ? 'kite' : 'vega';
  const s = result.stats;
  const clamp = (n: number, max: number) => Math.max(0, Math.min(max, Math.round(n)));
  try {
    const response = await fetch('./api/taunt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        speaker: who,
        stage,
        mission: result.mission.title,
        outcome: result.won ? 'win' : 'loss',
        stats: {
          livesLost: clamp(result.maxLives - result.lives, 99),
          waves: clamp(Math.max(1, result.mission.rules.waves ?? 10), 30),
          waveReached: clamp(result.wave, 30),
          seconds: clamp(result.seconds, 7200),
          towers: { circle: clamp(s.built.circle, 200), square: clamp(s.built.square, 200), triangle: clamp(s.built.triangle, 200) },
          types: { antimatter: clamp(s.types.antimatter, 200), plasma: clamp(s.types.plasma, 200), ion: clamp(s.types.ion, 200) },
          abilities: clamp(s.abilities, 200),
          evolutions: clamp(s.evolutions, 200),
          sold: clamp(s.sold, 200),
          bestCombo: clamp(s.bestCombo, 999),
        },
      }),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { line?: unknown };
    return typeof data.line === 'string' && data.line.length > 0 ? { who, line: data.line } : null;
  } catch {
    return null;
  }
}

export { mission };
