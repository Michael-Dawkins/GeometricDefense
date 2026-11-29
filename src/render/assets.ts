import { Assets, Graphics, Rectangle, type Renderer, Texture } from 'pixi.js';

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

const generated = new Map<string, Texture>();

export function tex(name: string): Texture {
  return generated.get(name) ?? Assets.get<Texture>(name);
}

/** URL of an illustration (backdrops, portraits, cutscene panels…). */
export function artUrl(name: string): string {
  return `${ASSET_BASE}art/${name}.webp`;
}

/** Loads an illustration as a texture; resolves to null when it is missing. */
export async function loadArt(name: string): Promise<Texture | null> {
  try {
    return await Assets.load<Texture>(artUrl(name));
  } catch {
    return null;
  }
}

function polygon(sides: number, radius: number, rotation: number): number[] {
  const points: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = rotation + (i * 2 * Math.PI) / sides;
    points.push(50 + radius * Math.cos(a), 50 + radius * Math.sin(a));
  }
  return points;
}

/**
 * The enemies added in the web version have no sprite: they are drawn here in
 * the style of the original ones (thin outline, filled when elite, soft glow).
 */
export function buildShapeTextures(renderer: Renderer): void {
  const shapes: Record<string, number[]> = {
    diamond: polygon(4, 30, 0),
    hexagon: polygon(6, 27, 0),
    pentagon: polygon(5, 28, 0),
    // A dart with swept wings, pointing right.
    wisp: [80, 50, 28, 22, 40, 50, 28, 78],
  };
  const frame = new Rectangle(0, 0, 100, 100);
  const bake = (name: string, g: Graphics) => {
    generated.set(name, renderer.generateTexture({ target: g, frame, resolution: 1, antialias: true }));
    g.destroy();
  };
  for (const [name, points] of Object.entries(shapes)) {
    bake(`enemy-${name}-center`, new Graphics().poly(points).stroke({ width: 5, color: 0xffffff, join: 'miter' }));
    bake(`enemy-${name}-center-boss`, new Graphics().poly(points).fill(0xffffff));
    const glow = new Graphics();
    for (let width = 26; width >= 5; width -= 3) {
      glow.poly(points).stroke({ width, color: 0xffffff, alpha: 0.075, join: 'round' });
    }
    bake(`enemy-${name}-glow`, glow);
  }
  // A soft round spark for particles.
  const spark = new Graphics();
  for (let r = 16; r >= 2; r -= 2) spark.circle(16, 16, r).fill({ color: 0xffffff, alpha: 0.16 });
  generated.set(
    'spark',
    renderer.generateTexture({ target: spark, frame: new Rectangle(0, 0, 32, 32), resolution: 1, antialias: true }),
  );
  spark.destroy();
}
