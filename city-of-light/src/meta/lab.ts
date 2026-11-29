import type { Perks } from '../sim/rules';
import type { TowerType } from '../sim/types';

export type Branch = 'circle' | 'square' | 'triangle' | 'energy' | 'command' | 'logistics';

export interface LabNode {
  id: string;
  branch: Branch;
  name: string;
  text: string;
  cost: number;
  /** Node that must be owned first. */
  needs?: string;
  /** Campaign mission that must be won first. */
  afterMission?: number;
}

export const BRANCHES: { id: Branch; name: string; color: string }[] = [
  { id: 'circle', name: 'Circle', color: '#d85cff' },
  { id: 'square', name: 'Square', color: '#3adcff' },
  { id: 'triangle', name: 'Triangle', color: '#fff25a' },
  { id: 'energy', name: 'Energies', color: '#7dffb0' },
  { id: 'command', name: 'Command', color: '#ffb347' },
  { id: 'logistics', name: 'Logistics', color: '#ffffff' },
];

function shape(type: TowerType, label: string, hint: [string, string]): LabNode[] {
  return [
    { id: `${type}-range`, branch: type, name: 'Long optics', text: `${label} range +10 %`, cost: 10 },
    { id: `${type}-damage`, branch: type, name: 'Hot core', text: `${label} damage +12 %`, cost: 15, needs: `${type}-range` },
    {
      id: `${type}-evolve`,
      branch: type,
      name: 'Evolution',
      text: `Level 5: ${hint[0]} or ${hint[1]}`,
      cost: 25,
      needs: `${type}-damage`,
      afterMission: 6,
    },
  ];
}

export const LAB: LabNode[] = [
  ...shape('circle', 'Circle', ['Sniper', 'Gatling']),
  ...shape('square', 'Square', ['Inferno', 'Quake']),
  ...shape('triangle', 'Triangle', ['Prism', 'Railgun']),
  { id: 'deep-cold', branch: 'energy', name: 'Deep cold', text: 'Antimatter slows 20 % harder', cost: 15 },
  { id: 'coupling', branch: 'energy', name: 'Plasma coupling', text: 'Plasma links give +5 % more', cost: 15, afterMission: 4 },
  { id: 'capacitors', branch: 'energy', name: 'Capacitors', text: 'Ion charge fills 40 % faster', cost: 15, afterMission: 7 },
  { id: 'resonance', branch: 'energy', name: 'Resonance', text: 'Trinity bonus +10 %', cost: 20, needs: 'coupling' },
  { id: 'quick-reset', branch: 'command', name: 'Quick reset', text: 'Abilities recharge 20 % faster', cost: 20, afterMission: 5 },
  { id: 'amplifier', branch: 'command', name: 'Amplifier', text: 'Abilities are 30 % stronger', cost: 20, needs: 'quick-reset' },
  { id: 'funding', branch: 'logistics', name: 'Funding', text: 'Start with 100 more', cost: 10 },
  { id: 'bastion', branch: 'logistics', name: 'Bastion', text: 'Start with 3 more lives', cost: 15 },
  { id: 'salvage', branch: 'logistics', name: 'Salvage', text: 'Towers sell for 70 %', cost: 10, needs: 'funding' },
  { id: 'bounties', branch: 'logistics', name: 'Bounties', text: 'Kills pay 10 % more', cost: 20, needs: 'salvage' },
  { id: 'early-bird', branch: 'logistics', name: 'Early bird', text: 'Early-wave bonus +50 %', cost: 10, needs: 'funding' },
];

export function labNode(id: string): LabNode {
  const node = LAB.find((n) => n.id === id);
  if (!node) throw new Error(`Unknown lab node ${id}`);
  return node;
}

/** Applies the owned nodes to the perks handed to the simulation. */
export function applyLab(owned: ReadonlySet<string>, perks: Perks): { money: number; lives: number } {
  let money = 0;
  let lives = 0;
  for (const type of ['circle', 'square', 'triangle'] as TowerType[]) {
    if (owned.has(`${type}-range`)) perks.range[type] *= 1.1;
    if (owned.has(`${type}-damage`)) perks.damage[type] *= 1.12;
  }
  if (owned.has('deep-cold')) perks.slow = 0.4;
  if (owned.has('coupling')) perks.plasmaLink += 5;
  if (owned.has('capacitors')) perks.ionCharge *= 1.4;
  if (owned.has('resonance')) perks.trinity += 10;
  if (owned.has('quick-reset')) perks.abilityCooldown *= 0.8;
  if (owned.has('amplifier')) perks.abilityPower *= 1.3;
  if (owned.has('funding')) money += 100;
  if (owned.has('bastion')) lives += 3;
  if (owned.has('salvage')) perks.sellRatio = 0.7;
  if (owned.has('bounties')) perks.bounty *= 1.1;
  if (owned.has('early-bird')) perks.earlyBonus *= 1.5;
  return { money, lives };
}
