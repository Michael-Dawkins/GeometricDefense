import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { app, go, profileVersion } from '../../app/state';
import { artUrl } from '../../render/assets';
import type { DamageType, EnemyType, Evolution, TowerType } from '../../sim/types';
import { MISSIONS } from '../../story/campaign';
import { CAST, type Who } from '../../story/cast';
import {
  ABILITY_HINT,
  ABILITY_NAME,
  Button,
  ENERGY_COLOR,
  ENERGY_HINT,
  ENERGY_NAME,
  EVOLUTION_HINT,
  EVOLUTION_NAME,
  TOWER_HINT,
  TOWER_NAME,
} from '../common';

export const ENEMY_INFO: Record<EnemyType | 'giant', { name: string; short: string; text: string }> = {
  triangle: { name: 'Sprinter', short: 'Runs when badly hurt', text: 'Light and quick. Below a quarter of its life it doubles its speed: finish what you start.' },
  square: { name: 'Mender', short: 'Heals those around it', text: 'Every few seconds it restores 40 % of the life of everything nearby. Kill it first, or burn the whole group at once.' },
  circle: { name: 'Shielded', short: 'A shield that grows back', text: 'A quarter of its life sits in a shield that regenerates in three seconds unless it is broken for good.' },
  diamond: { name: 'Splitter', short: 'Breaks into two fast shards', text: 'Destroying it releases two smaller, faster diamonds. Area damage and piercing beams deal with the swarm.' },
  hexagon: { name: 'Heavy', short: 'Cannot be slowed', text: 'More than twice the life of a sprinter, and antimatter does nothing to its pace. Plasma, and patience.' },
  pentagon: { name: 'Warden', short: 'Halves damage around it', text: 'Everything inside its dome takes half damage. The warden itself does not. Set a tower to target the strongest.' },
  wisp: { name: 'Wisp', short: 'Flies straight over the maze', text: 'Ignores your walls and flies in a line from the gate to the core. Squares cannot touch it; circles and triangles can.' },
  giant: { name: 'Giant', short: 'Costs five lives', text: 'Closes certain waves. Eleven times the life of a sprinter, shrugs off half of any stasis, and takes five lives if it arrives.' },
};

const CAST_TEXT: Record<Who, string> = {
  vega: 'The tactical intelligence in your console. Precise, dry, and more loyal than her makers intended.',
  orin: 'Head of the Wardens. He has held the city together for fifteen years, and never says what it cost.',
  kite: 'Field engineer. Builds the towers, breaks the rules, talks too fast, is usually right.',
  meridian: 'The voice inside the Red Shift. She knows this city better than anyone alive.',
};

type Tab = 'towers' | 'enemies' | 'cast';

function firstMissionOf(kind: EnemyType): number {
  return MISSIONS.find((m) => m.newEnemies.includes(kind))?.index ?? 1;
}

export function Codex(): JSX.Element {
  void profileVersion.value;
  const { profile } = app();
  const [tab, setTab] = useState<Tab>('towers');
  const reach = profile.progress + 1;
  const loadout = profile.loadout(profile.nextMission);
  const towers: TowerType[] = ['circle', 'square', 'triangle'];
  const energies: DamageType[] = ['antimatter', 'plasma', 'ion'];
  const evolutions: [TowerType, Evolution][] = [
    ['circle', 'sniper'],
    ['circle', 'gatling'],
    ['square', 'inferno'],
    ['square', 'quake'],
    ['triangle', 'prism'],
    ['triangle', 'railgun'],
  ];
  const enemies: (EnemyType | 'giant')[] = ['triangle', 'square', 'circle', 'diamond', 'giant', 'hexagon', 'pentagon', 'wisp'];

  return (
    <div class="screen codex" data-testid="codex">
      <header class="topbar">
        <Button class="ghost" onClick={() => go(profile.started ? { name: 'campaign' } : { name: 'title' })}>
          ◂ Back
        </Button>
        <div class="topbar-title">
          <h1>Codex</h1>
        </div>
        <div class="tabs">
          {(['towers', 'enemies', 'cast'] as Tab[]).map((t) => (
            <Button key={t} class={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
              {t === 'towers' ? 'Arsenal' : t === 'enemies' ? 'Red Shift' : 'Voices'}
            </Button>
          ))}
        </div>
      </header>

      <div class="codex-body">
        {tab === 'towers' && (
          <>
            <h3>Towers</h3>
            <div class="plates">
              {towers.map((t) => {
                const known = loadout.towers.includes(t);
                return (
                  <article class={`plate ${known ? '' : 'unknown'}`} key={t}>
                    <img src={artUrl(`codex-tower-${t}`)} alt="" loading="lazy" />
                    <h4>{known ? TOWER_NAME[t] : '???'}</h4>
                    <p>{known ? TOWER_HINT[t] : 'Not issued yet.'}</p>
                  </article>
                );
              })}
            </div>
            <h3>Energies</h3>
            <div class="plates slim">
              {energies.map((e) => {
                const known = loadout.energies.includes(e);
                return (
                  <article class={`plate ${known ? '' : 'unknown'}`} key={e} style={{ '--accent': ENERGY_COLOR[e] }}>
                    <i class="energy-dot huge" />
                    <h4>{known ? ENERGY_NAME[e] : '???'}</h4>
                    <p>{known ? ENERGY_HINT[e] : 'Not issued yet.'}</p>
                  </article>
                );
              })}
              <article class="plate" style={{ '--accent': '#ffffff' }}>
                <span class="glyph huge">⧉</span>
                <h4>Links</h4>
                <p>Towers that touch share powers: plasma adds damage, antimatter adds slow, ion collects charge. Touch both other shapes for the trinity bonus.</p>
              </article>
            </div>
            <h3>Evolutions</h3>
            <div class="plates">
              {evolutions.map(([t, evo]) => {
                const known = loadout.evolutions.includes(t);
                return (
                  <article class={`plate ${known ? '' : 'unknown'}`} key={evo}>
                    <img src={artUrl(`codex-evo-${evo}`)} alt="" loading="lazy" />
                    <h4>{known ? EVOLUTION_NAME[evo] : '???'}</h4>
                    <p>{known ? EVOLUTION_HINT[evo] : 'Researched in the Lab.'}</p>
                  </article>
                );
              })}
            </div>
            {loadout.abilities.length > 0 && (
              <>
                <h3>Abilities</h3>
                <div class="plates slim">
                  {loadout.abilities.map((a) => (
                    <article class="plate" key={a}>
                      <img class="icon" src={artUrl(`icon-${a}`)} alt="" loading="lazy" />
                      <h4>{ABILITY_NAME[a]}</h4>
                      <p>{ABILITY_HINT[a]}</p>
                    </article>
                  ))}
                </div>
              </>
            )}
          </>
        )}
        {tab === 'enemies' && (
          <div class="plates">
            {enemies.map((kind) => {
              const known = kind === 'giant' ? reach >= 3 : reach >= firstMissionOf(kind);
              const info = ENEMY_INFO[kind];
              return (
                <article class={`plate enemy ${known ? '' : 'unknown'}`} key={kind}>
                  <img src={artUrl(`codex-enemy-${kind}`)} alt="" loading="lazy" />
                  <h4>{known ? info.name : '???'}</h4>
                  <p>{known ? info.text : 'Not encountered yet.'}</p>
                </article>
              );
            })}
          </div>
        )}
        {tab === 'cast' && (
          <div class="plates wide">
            {(Object.keys(CAST) as Who[]).map((who) => {
              const known = who !== 'meridian' || profile.progress >= 3;
              const c = CAST[who];
              return (
                <article class={`plate person ${known ? '' : 'unknown'}`} key={who} style={{ '--accent': c.color }}>
                  <img src={artUrl(`portrait-${who}-${c.mood}`)} alt="" loading="lazy" />
                  <h4>{known ? c.name : '???'}</h4>
                  <span class="eyebrow">{known ? c.role : 'Unknown signal'}</span>
                  <p>{known ? CAST_TEXT[who] : 'There is something underneath the static.'}</p>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
