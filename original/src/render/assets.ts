import { Assets, Texture } from 'pixi.js';

const SPRITES = [
  'bullet',
  'health-bar',
  'tile',
  'tower-range',
  'tower-range-square',
  'tower-upgrade-button',
  'neon-line',
  'neon-line-glow',
  'enemy-circle-center',
  'enemy-circle-center-boss',
  'enemy-circle-glow',
  'enemy-circle-shield',
  'enemy-square-center',
  'enemy-square-center-boss',
  'enemy-square-glow',
  'enemy-triangle-center',
  'enemy-triangle-center-boss',
  'enemy-triangle-glow',
  'dollar',
  'heart',
  'time',
  'pause-btn',
  'play-btn',
  'place-tile-icon',
  'plasma-icon',
  'ion-charge-icon',
  'snail-icon',
  'range-booster-icon',
  'damage-booster-icon',
];

for (const shape of ['circle', 'square', 'triangle']) {
  for (let level = 1; level <= 4; level++) {
    SPRITES.push(`tower-${shape}_${level}`, `tower-${shape}_${level}-glow`);
  }
}

export const ASSET_BASE = `${import.meta.env.BASE_URL}assets/`;

/** Pixels per world unit of the original sprites. */
export const PPU = 100;
export const TOWER_PPU = 240;

export async function loadAssets(): Promise<void> {
  for (const name of SPRITES) Assets.add({ alias: name, src: `${ASSET_BASE}sprites/${name}.png` });
  const font = new FontFace('Exo', `url(${ASSET_BASE}fonts/Exo-Medium.ttf)`);
  const [, loaded] = await Promise.all([Assets.load(SPRITES), font.load()]);
  document.fonts.add(loaded);
}

export function tex(name: string): Texture {
  return Assets.get<Texture>(name);
}
