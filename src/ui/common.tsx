import type { ComponentChildren, JSX } from 'preact';
import { app } from '../app/state';
import { artUrl } from '../render/assets';
import type { AbilityId, DamageType, Evolution, TowerType } from '../sim/types';

export const ENERGY_COLOR: Record<DamageType, string> = {
  antimatter: '#d85cff',
  plasma: '#3adcff',
  ion: '#fff25a',
};

export const ENERGY_NAME: Record<DamageType, string> = { antimatter: 'Antimatter', plasma: 'Plasma', ion: 'Ion' };
export const ENERGY_HINT: Record<DamageType, string> = {
  antimatter: 'Slows enemies',
  plasma: 'Hits harder, boosts neighbours',
  ion: 'Stores charge: hold to release',
};
export const TOWER_NAME: Record<TowerType, string> = { circle: 'Circle', square: 'Square', triangle: 'Triangle' };
export const TOWER_HINT: Record<TowerType, string> = {
  circle: 'Guided bolts, one target',
  square: 'Burns everything around it',
  triangle: 'Aims, three piercing beams',
};
export const ABILITY_NAME: Record<AbilityId, string> = { overclock: 'Overclock', stasis: 'Stasis', lance: 'Lance', aegis: 'Aegis' };
export const ABILITY_HINT: Record<AbilityId, string> = {
  overclock: 'All towers fire twice as fast for 6 s',
  stasis: 'Freezes every enemy for 3 s',
  lance: 'Strike an area from orbit',
  aegis: 'Nothing gets past the core for 8 s',
};
export const EVOLUTION_NAME: Record<Evolution, string> = {
  sniper: 'Sniper',
  gatling: 'Gatling',
  inferno: 'Inferno',
  quake: 'Quake',
  prism: 'Prism',
  railgun: 'Railgun',
};
export const EVOLUTION_HINT: Record<Evolution, string> = {
  sniper: 'Huge range and damage, slow, hunts the strongest',
  gatling: 'Very fast; hits mark the target (+15 % damage taken)',
  inferno: 'Burns harder the longer enemies stay',
  quake: 'Shockwaves that stun',
  prism: 'Six beams instead of three',
  railgun: 'One enormous beam',
};

/** The neon outline of a tower shape. Coloured by `currentColor`. */
export function ShapeIcon({ shape, size = 40 }: { shape: TowerType; size?: number }): JSX.Element {
  return (
    <svg class="shape-icon" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      {shape === 'circle' && <circle cx="24" cy="24" r="16" />}
      {shape === 'square' && <rect x="8.5" y="8.5" width="31" height="31" />}
      {shape === 'triangle' && <polygon points="24,6.5 42,39.5 6,39.5" />}
    </svg>
  );
}

export function Art({ name, class: className = '' }: { name: string; class?: string }): JSX.Element {
  return <div class={`art ${className}`} style={{ backgroundImage: `url(${artUrl(name)})` }} />;
}

interface ButtonProps {
  onClick: () => void;
  children: ComponentChildren;
  class?: string;
  disabled?: boolean;
  title?: string;
  testId?: string;
}

/** Every button of the menus: plays the interface click. */
export function Button({ onClick, children, class: className = '', disabled, title, testId }: ButtonProps): JSX.Element {
  return (
    <button
      type="button"
      class={`btn ${className}`}
      disabled={disabled}
      title={title}
      data-testid={testId}
      onClick={() => {
        app().audio.sfx('ui-click');
        onClick();
      }}
    >
      {children}
    </button>
  );
}

export function Medal({ kind, on, fresh = false }: { kind: 'victory' | 'flawless' | 'challenge'; on: boolean; fresh?: boolean }): JSX.Element {
  const glyph = kind === 'victory' ? '◆' : kind === 'flawless' ? '●' : '▲';
  return <span class={`medal ${kind} ${on ? 'on' : ''} ${fresh ? 'fresh' : ''}`}>{glyph}</span>;
}

export function Shards({ amount }: { amount: number }): JSX.Element {
  return (
    <span class="shards" title="Shards: earned with medals, spent in the Lab">
      <span class="shard-glyph">✦</span>
      {amount}
    </span>
  );
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
