import { describe, expect, it } from 'vitest';
import { LAB, applyLab } from '../src/meta/lab';
import { Profile } from '../src/meta/profile';
import { MemorySaveStore } from '../src/meta/save';
import { defaultPerks } from '../src/sim/rules';
import { MISSIONS, challengeMet, challengeText, mission, storyUnlocks } from '../src/story/campaign';
import { MISSION_SCRIPTS } from '../src/story/script';
import { MAP_DATA } from '../src/data/maps';
import { makeGame, seeded } from './helpers';

function statsOf(overrides: Record<string, unknown> = {}) {
  return { ...makeGame().stats, ...overrides } as ReturnType<typeof makeGame>['stats'];
}

describe('campaign data', () => {
  it('is twelve missions in order, each with a map, a script and a challenge', () => {
    expect(MISSIONS.map((m) => m.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (const m of MISSIONS) {
      expect(MAP_DATA[m.map], m.id).toBeDefined();
      expect(MISSION_SCRIPTS[m.id], m.id).toBeDefined();
      expect(challengeText(m.challenge).length).toBeGreaterThan(5);
      expect(m.act).toBe(Math.ceil(m.index / 3));
    }
    expect(MISSIONS[11].rules.finalBoss).toBe(true);
  });

  it('hands out towers, energies and abilities along the story', () => {
    expect(storyUnlocks(1)).toMatchObject({ towers: ['circle'], energies: ['antimatter'], abilities: [], lab: false });
    expect(storyUnlocks(4).towers).toEqual(['circle', 'square', 'triangle']);
    expect(storyUnlocks(7).energies).toEqual(['antimatter', 'plasma', 'ion']);
    expect(storyUnlocks(12).abilities).toEqual(['overclock', 'stasis', 'lance', 'aegis']);
    expect(storyUnlocks(9).targeting).toBe(true);
    expect(storyUnlocks(3).lab).toBe(true);
  });

  it('judges challenges from what happened in the game', () => {
    expect(challengeMet({ kind: 'maxTowers', n: 7 }, statsOf({ peakTowers: 7 }), 0)).toBe(true);
    expect(challengeMet({ kind: 'maxTowers', n: 7 }, statsOf({ peakTowers: 8 }), 0)).toBe(false);
    expect(challengeMet({ kind: 'noSell' }, statsOf({ sold: 1 }), 0)).toBe(false);
    expect(challengeMet({ kind: 'underSeconds', n: 540 }, statsOf(), 539)).toBe(true);
    expect(challengeMet({ kind: 'noAbility', id: 'aegis' }, statsOf({ used: { overclock: 3, stasis: 0, lance: 0, aegis: 0 } }), 0)).toBe(true);
    expect(challengeMet({ kind: 'trinity' }, statsOf({ trinity: true }), 0)).toBe(true);
  });
});

describe('profile', () => {
  it('opens missions one at a time and pays shards for new medals only', () => {
    const profile = new Profile(new MemorySaveStore(), seeded(4));
    const first = mission('m01');
    expect(profile.unlocked(first)).toBe(true);
    expect(profile.unlocked(mission('m02'))).toBe(false);
    expect(profile.started).toBe(false);

    const a = profile.completeMission(first, statsOf({ peakTowers: 9 }), 8, 10, 300, 1000);
    expect(a.medals).toEqual({ victory: true, flawless: false, challenge: false });
    expect(a.shards).toBe(10);
    expect(a.unlockedNext?.id).toBe('m02');
    expect(profile.unlocked(mission('m02'))).toBe(true);

    const b = profile.completeMission(first, statsOf({ peakTowers: 5 }), 10, 10, 300, 900);
    expect(b.fresh).toEqual({ victory: false, flawless: true, challenge: true });
    expect(b.shards).toBe(10);
    expect(b.newBest).toBe(false);
    expect(b.unlockedNext).toBeNull();
    expect(profile.shards).toBe(20);
    expect(profile.record('m01')).toMatchObject({ score: 1000, plays: 2 });
    expect(profile.medalCount).toBe(3);

    const c = profile.completeMission(first, statsOf({ peakTowers: 5 }), 10, 10, 300, 900);
    expect(c.shards).toBe(0);
  });

  it('persists, and a reset keeps only the settings', () => {
    const store = new MemorySaveStore();
    const profile = new Profile(store, seeded());
    profile.completeMission(mission('m01'), statsOf(), 10, 10, 100, 500);
    profile.updateSettings({ music: 0.2 });
    profile.markSeen('intro');
    const again = new Profile(store, seeded());
    expect(again.progress).toBe(1);
    expect(again.settings.music).toBe(0.2);
    expect(again.hasSeen('intro')).toBe(true);
    again.reset();
    const third = new Profile(store, seeded());
    expect(third.progress).toBe(0);
    expect(third.settings.music).toBe(0.2);
  });

  it('the Lab sells boosts in order and they reach the game', () => {
    const profile = new Profile(new MemorySaveStore(), seeded());
    expect(profile.labOpen).toBe(false);
    for (const id of ['m01', 'm02', 'm03']) profile.completeMission(mission(id), statsOf({ earlyCalls: 9 }), 10, 10, 100, 500);
    expect(profile.labOpen).toBe(true);
    expect(profile.shards).toBe(60);
    expect(profile.labBlocker('circle-damage')).toBe('Needs Long optics');
    expect(profile.buy('circle-damage')).toBe(false);
    expect(profile.buy('circle-range')).toBe(true);
    expect(profile.buy('circle-damage')).toBe(true);
    expect(profile.labBlocker('circle-evolve')).toBe('Win mission 6 first');
    expect(profile.buy('funding')).toBe(true);
    expect(profile.buy('bastion')).toBe(true);
    expect(profile.shards).toBe(10);
    const setup = profile.gameSetup(mission('m04'));
    expect(setup.money).toBe(700);
    expect(setup.lives).toBe(13);
    expect(setup.perks.damage.circle).toBeCloseTo(1.12);
    expect(setup.perks.range.circle).toBeCloseTo(1.1);
    expect(setup.rules.waves).toBe(8);
    expect(profile.loadout(mission('m04')).towers).toContain('triangle');
    expect(profile.loadout(mission('m01')).towers).toContain('triangle'); // replays use everything earned
  });

  it('every Lab node is affordable in the end and changes something', () => {
    const total = LAB.reduce((sum, n) => sum + n.cost, 0);
    expect(total).toBeGreaterThan(MISSIONS.length * 20); // more to buy than a perfect campaign pays: choices matter
    const perks = defaultPerks();
    const bonus = applyLab(new Set(LAB.map((n) => n.id)), perks);
    expect(bonus).toEqual({ money: 100, lives: 3 });
    expect(perks.slow).toBe(0.4);
    expect(perks.abilityCooldown).toBeCloseTo(0.8);
    for (const node of LAB) if (node.needs) expect(LAB.some((n) => n.id === node.needs)).toBe(true);
  });
});
