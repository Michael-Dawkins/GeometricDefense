import { AdvancedBloomFilter } from 'pixi-filters';
import { Container, Graphics, Rectangle, Sprite, Text } from 'pixi.js';
import {
  ENEMY_COLOR,
  damageTypeColor,
  lerpRgb,
  neonPair,
  rgb,
  tileTypeColor,
  toHex,
  withSaturation,
} from '../sim/color';
import type { Game } from '../sim/game';
import {
  CELL,
  type BoosterKind,
  type Cell,
  type Enemy,
  type GameEvent,
  type Rgb,
  type Tower,
  type TowerType,
} from '../sim/types';
import { MAX_TOWER_LEVEL, TOWER_LEVELS, TOWER_SCALE } from '../sim/values';
import { PPU, TOWER_PPU, tex } from './assets';
import { Effects } from './effects';
import { type Layout, worldToScreenX, worldToScreenY } from './layout';

export type Ghost =
  | { kind: 'tower'; type: TowerType; cell: Cell | null; valid: boolean; path: Cell[] | null }
  | { kind: 'booster'; booster: BoosterKind; cell: Cell | null; valid: boolean };

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function inRect(r: Rect | null, x: number, y: number): boolean {
  return r !== null && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

interface TileState {
  r: number;
  g: number;
  b: number;
  a: number;
  animating: boolean;
  pulse: { color: Rgb; alpha: number; timer: number; duration: number; left: number; endless: boolean } | null;
}

interface TowerView {
  root: Container;
  glow: Sprite;
  center: Sprite;
  wave: Sprite | null;
  wavePhase: number;
  spin: number;
  charge: Sprite | null;
  ring: Sprite | null;
  pips: Graphics;
  /** Smoothed heading of a triangle, in degrees. */
  heading: number;
  level: number;
}

interface EnemyView {
  root: Container;
  glow: Sprite;
  center: Sprite;
  shield: Sprite | null;
  bar: Sprite;
}

const TILE_ALPHA = 0.15;
const TILE_FADE_TIME = 0.6;
const SHIELD_TINT = toHex(rgb(0.966, 1, 0.75));
const GOLD = 0xffe066;
const PATH_COLOR = toHex(rgb(1, 0.38, 0.38));
const HEAL_COLOR = rgb(0.3, 1, 0.45);
const FIREWORK_COLORS: Rgb[] = [damageTypeColor('plasma'), damageTypeColor('antimatter'), damageTypeColor('ion')];

function easeOutBack(t: number): number {
  const k = Math.min(1, Math.max(0, t)) - 1;
  return 1 + 2.7 * k * k * k + 1.7 * k * k;
}

function sprite(name: string, additive = false): Sprite {
  const s = new Sprite(tex(name));
  s.anchor.set(0.5);
  if (additive) s.blendMode = 'add';
  return s;
}

/** Draws the playfield: tiles, towers, enemies, projectiles and their glow. */
export class FieldView {
  /** Everything that glows; a bloom filter is applied on top. */
  readonly world = new Container();
  /** Crisp elements drawn above the bloom: dimming and the tower menu. */
  readonly overlay = new Container();

  upgradeHit: Rect | null = null;
  sellHit: Rect | null = null;

  private layout!: Layout;
  private readonly effects = new Effects();
  private readonly backdrop = new Graphics();
  private readonly tilesLayer = new Container();
  private readonly pathGraphics = new Graphics();
  private readonly linkGraphics = new Graphics();
  private readonly frameFlash = new Graphics();
  private readonly bannerText = new Text({ text: '', style: { fontFamily: 'Exo', fontSize: 48, fill: 0xffffff } });
  private banner = { life: 0, total: 1 };
  private flash = 0;
  private fireworks = 0;
  private fireworkTimer = 0;
  private readonly border = new Graphics();
  private readonly underLayer = new Container();
  private readonly marksLayer = new Container();
  private readonly towersLayer = new Container();
  private readonly enemiesLayer = new Container();
  private readonly shotsLayer = new Container();
  private readonly barsLayer = new Container();

  private tileSprites: Sprite[] = [];
  private tileStates: TileState[] = [];
  private readonly towerViews = new Map<Tower, TowerView>();
  private readonly enemyViews = new Map<Enemy, EnemyView>();
  private readonly bulletPool: Sprite[] = [];
  private readonly laserPool: { glow: Sprite; core: Sprite }[] = [];

  private readonly goal = new Container();
  private readonly spawner = new Container();
  private readonly rangeCircle = sprite('tower-range');
  private readonly rangeSquare = sprite('tower-range-square');
  private readonly ghostSprite = new Sprite();
  private readonly ghostTile = sprite('tile');

  private readonly dim = new Graphics();
  private readonly menu = new Container();
  private menuFor: Tower | null = null;
  private menuSignature = '';
  private upgradeIcon: Sprite | null = null;
  private upgradeLabel: Text | null = null;
  private dpsLabel: Text | null = null;

  private readonly bloom = new AdvancedBloomFilter({
    threshold: 0.3,
    bloomScale: 0.85,
    brightness: 1,
    blur: 5,
    quality: 5,
  });
  private clock = 0;
  private shake = { start: -10, duration: 0, seed: 0 };

  constructor(private readonly game: Game) {
    this.world.addChild(
      this.backdrop,
      this.tilesLayer,
      this.pathGraphics,
      this.underLayer,
      this.border,
      this.linkGraphics,
      this.marksLayer,
      this.towersLayer,
      this.enemiesLayer,
      this.shotsLayer,
      this.effects.glow,
      this.barsLayer,
    );
    this.world.filters = [this.bloom];

    const goalGlow = sprite('tower-circle_1-glow', true);
    this.goal.addChild(goalGlow, sprite('tower-circle_1'));
    const spawnGlow = sprite('tower-circle_1-glow', true);
    spawnGlow.tint = 0xff0000;
    const spawnCore = sprite('tower-circle_2');
    spawnCore.tint = toHex(rgb(1, 0.772, 0.772));
    this.spawner.addChild(spawnGlow, spawnCore);
    this.marksLayer.addChild(this.goal, this.spawner);

    this.ghostSprite.anchor.set(0.5);
    this.rangeCircle.visible = this.rangeSquare.visible = false;
    this.ghostSprite.visible = this.ghostTile.visible = false;
    this.underLayer.addChild(this.rangeCircle, this.rangeSquare, this.ghostTile);
    this.shotsLayer.addChild(this.ghostSprite);

    this.bannerText.anchor.set(0.5);
    this.bannerText.visible = false;
    this.overlay.addChild(this.effects.crisp, this.frameFlash, this.bannerText, this.dim, this.menu);
  }

  /** The glow pass is the costly part; slow devices can do without it. */
  setBloom(enabled: boolean): void {
    this.world.filters = enabled ? [this.bloom] : [];
  }

  // ---------------------------------------------------------------- layout

  /** Call after a resize or when another map is loaded. */
  setLayout(layout: Layout): void {
    this.layout = layout;
    this.world.filterArea = new Rectangle(0, 0, layout.width, layout.height);
    this.bloom.blur = Math.max(3, Math.min(8, layout.scale * 0.07));
    this.effects.setLayout(layout);
    this.buildTiles();
    this.drawBorder();
    this.drawBackdrop();
    this.bannerText.style.fontSize = Math.max(22, Math.min(layout.width * 0.085, layout.hudTop * 0.16));
    this.bannerText.position.set(layout.width / 2, layout.hudTop * 0.4);
    const grid = this.game.grid;
    const k = (TOWER_SCALE * layout.scale) / TOWER_PPU;
    this.goal.scale.set(k);
    this.goal.position.set(this.sx(grid.centerX(grid.goal)), this.sy(grid.centerY(grid.goal)));
    this.spawner.scale.set(k);
    this.spawner.position.set(this.sx(grid.centerX(grid.start)), this.sy(grid.centerY(grid.start)));
    this.dim.clear().rect(0, 0, layout.width, layout.hudTop).fill({ color: 0x000000, alpha: 0.82 });
    for (const view of this.towerViews.values()) this.destroyTowerView(view);
    this.towerViews.clear();
    this.menuFor = null;
  }

  private sx(x: number): number {
    return worldToScreenX(this.layout, x);
  }

  private sy(y: number): number {
    return worldToScreenY(this.layout, y);
  }

  private buildTiles(): void {
    const grid = this.game.grid;
    const sameMap = this.tileStates.length === grid.cells.length;
    for (const s of this.tileSprites) s.destroy();
    this.tileSprites = [];
    if (!sameMap) this.tileStates = [];
    const k = (0.1954 * this.layout.scale) / PPU;
    for (const cell of grid.cells) {
      const s = sprite('tile');
      s.scale.set(k);
      s.position.set(this.sx(grid.centerX(cell)), this.sy(grid.centerY(cell)));
      this.tilesLayer.addChild(s);
      this.tileSprites[cell.index] = s;
      if (!sameMap) {
        this.tileStates[cell.index] = { r: 1, g: 1, b: 1, a: TILE_ALPHA, animating: false, pulse: null };
      }
    }
  }

  /** Forget tile animations and effects (new map). */
  resetTiles(): void {
    this.tileStates = [];
    this.effects.clear();
    this.fireworks = 0;
  }

  /** A big message across the field: "WAVE 3", "BOSS"... */
  showBanner(label: string, color: Rgb, seconds = 1.8): void {
    this.bannerText.text = label;
    this.bannerText.tint = toHex(withSaturation(color, 0.35));
    this.banner = { life: seconds, total: seconds };
  }

  /** Celebration: bursts all over the map for a few seconds. */
  celebrate(seconds: number): void {
    this.fireworks = seconds;
  }

  /** A faint grid across the whole screen, as if the map went on for ever. */
  private drawBackdrop(): void {
    const { width, hudTop, scale, originX, originY } = this.layout;
    const cell = CELL * scale;
    const g = this.backdrop.clear();
    for (let x = originX % cell; x < width; x += cell) g.moveTo(x, 0).lineTo(x, hudTop);
    for (let y = originY % cell; y < hudTop; y += cell) g.moveTo(0, y).lineTo(width, y);
    g.stroke({ width: 1, color: 0xffffff, alpha: 0.045 });
  }

  private drawBorder(): void {
    const { scale } = this.layout;
    const grid = this.game.grid;
    const x = this.sx(0);
    const y = this.sy(grid.height * CELL);
    const w = grid.width * CELL * scale;
    const h = grid.height * CELL * scale;
    const glow = Math.max(4, 0.11 * scale);
    this.border
      .clear()
      .rect(x, y, w, h)
      .stroke({ width: glow, color: 0xff0000, alpha: 0.35 })
      .rect(x, y, w, h)
      .stroke({ width: Math.max(1.5, glow / 5), color: toHex(rgb(1, 0.779, 0.779)), alpha: 1 });
  }

  // ---------------------------------------------------------------- events

  handleEvent(event: GameEvent): void {
    switch (event.type) {
      case 'tileEnter': {
        const state = this.tileStates[event.cell];
        if (state && this.game.grid.cells[event.cell].tile === 'normal') {
          state.animating = true;
          state.r = state.g = state.b = state.a = 1;
        }
        break;
      }
      case 'tilePulse':
        for (const index of event.cells) {
          const state = this.tileStates[index];
          if (!state) continue;
          state.animating = true;
          state.pulse = {
            color: event.color,
            alpha: event.alpha,
            timer: 0,
            duration: event.duration,
            left: event.duration * event.times,
            endless: false,
          };
        }
        break;
      case 'hit':
        this.effects.burst(event.x, event.y, event.color, 4, { speed: 0.9, life: 0.25, size: 0.07 });
        break;
      case 'enemyDied': {
        const big = event.scale / 0.3;
        this.effects.burst(event.x, event.y, ENEMY_COLOR, event.mega ? 70 : Math.round(10 + 6 * big), {
          speed: event.mega ? 2.6 : 1.1 + 0.4 * big,
          life: event.mega ? 1.1 : 0.55,
          size: event.mega ? 0.16 : 0.09,
        });
        this.effects.ring(event.x, event.y, ENEMY_COLOR, 0.05, event.mega ? 1.6 : 0.2 + 0.2 * big, event.mega ? 0.8 : 0.4);
        if (event.mega) this.effects.ring(event.x, event.y, rgb(1, 1, 1), 0.05, 2.6, 1.1, 0.05);
        if (event.bounty > 0) this.effects.floater(event.x, event.y, `+${event.bounty}`, GOLD, event.mega ? 1.6 : 1);
        break;
      }
      case 'built': {
        const color = damageTypeColor(event.tower.damageType);
        this.effects.ring(event.tower.x, event.tower.y, color, 0.1, 0.5, 0.35);
        this.effects.burst(event.tower.x, event.tower.y, color, 10, { speed: 0.9, life: 0.4 });
        break;
      }
      case 'upgraded': {
        const color = damageTypeColor(event.tower.damageType);
        this.effects.ring(event.tower.x, event.tower.y, color, 0.1, 0.7, 0.5);
        this.effects.ring(event.tower.x, event.tower.y, rgb(1, 1, 1), 0.05, 0.45, 0.35, 0.02);
        this.effects.burst(event.tower.x, event.tower.y, color, 18, { speed: 1.4, life: 0.6, angle: Math.PI / 2, spread: 1.6 });
        break;
      }
      case 'sold':
        this.effects.burst(event.x, event.y, event.color, 14, { speed: 1, life: 0.45 });
        this.effects.floater(event.x, event.y, `+${event.amount}`, GOLD);
        break;
      case 'healed':
        this.effects.ring(event.x, event.y, HEAL_COLOR, 0.1, 0.6, 0.5);
        break;
      case 'ionBurst': {
        const color = damageTypeColor('ion');
        this.effects.ring(event.x, event.y, color, 0.1, event.shape === 'square' ? 0.75 : 0.5, 0.45, 0.06);
        this.effects.burst(event.x, event.y, color, 26, { speed: 2, life: 0.5 });
        break;
      }
      case 'lifeLost':
        this.flash = 1;
        this.effects.ring(event.x, event.y, ENEMY_COLOR, 0.1, 1.2, 0.6, 0.07);
        this.effects.burst(event.x, event.y, ENEMY_COLOR, 24, { speed: 1.8, life: 0.6 });
        break;
      case 'waveStarted': {
        const start = this.game.grid.start;
        this.effects.ring(this.game.grid.centerX(start), this.game.grid.centerY(start), ENEMY_COLOR, 0.1, 0.9, 0.7, 0.05);
        break;
      }
      case 'shake':
        if (this.clock > this.shake.start + this.shake.duration * (4 / 3)) {
          this.shake = { start: this.clock, duration: event.duration, seed: Math.random() * 100 };
        }
        break;
      default:
        break;
    }
  }

  // ---------------------------------------------------------------- update

  update(simDt: number, realDt: number, selected: Tower | null, ghost: Ghost | null, dim: number): void {
    this.clock += realDt;
    this.updateTiles(simDt);
    this.updateTowers(simDt, realDt);
    this.updateEnemies();
    this.updateShots(simDt);
    this.updateRangeAndGhost(selected, ghost);
    this.drawPath(ghost && ghost.kind === 'tower' && ghost.cell ? ghost.path : null, ghost !== null && ghost.cell !== null);
    this.drawLinks();
    this.updateAmbience(realDt);
    this.effects.update(realDt);
    this.updateMenu(selected);
    this.dim.alpha = dim;
    this.dim.visible = dim > 0.01;
    this.world.x = this.shakeOffset() * this.layout.scale;
  }

  /** Dots flowing from the spawner to the base along the enemies' route. */
  private drawPath(preview: Cell[] | null, previewing: boolean): void {
    const g = this.pathGraphics.clear();
    // While a tower is dragged over a cell that would block everything, show no route at all.
    const path = previewing ? preview : this.game.globalPath;
    if (!path || path.length < 2) return;
    const grid = this.game.grid;
    const s = this.layout.scale;
    const spacing = 0.2;
    const radius = Math.max(1.2, 0.022 * s);
    let offset = (this.clock * 0.45) % spacing;
    for (let i = 1; i < path.length; i++) {
      const ax = grid.centerX(path[i - 1]);
      const ay = grid.centerY(path[i - 1]);
      const bx = grid.centerX(path[i]);
      const by = grid.centerY(path[i]);
      const length = Math.hypot(bx - ax, by - ay);
      for (; offset < length; offset += spacing) {
        const t = offset / length;
        g.circle(this.sx(ax + (bx - ax) * t), this.sy(ay + (by - ay) * t), radius);
      }
      offset -= length;
    }
    g.fill({ color: previewing ? 0xffffff : PATH_COLOR, alpha: previewing ? 0.75 : 0.5 });
  }

  /** Energy junctions between towers that touch, and the trinity halo. */
  private drawLinks(): void {
    const g = this.linkGraphics.clear();
    const s = this.layout.scale;
    const pulse = 0.5 + 0.5 * Math.sin(this.clock * 5);
    for (const [a, b] of this.game.linkedPairs()) {
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const dx = (b.x - a.x) * 0.2;
      const dy = (b.y - a.y) * 0.2;
      const colorA = toHex(damageTypeColor(a.damageType));
      const colorB = toHex(damageTypeColor(b.damageType));
      g.moveTo(this.sx(mx - dx), this.sy(my - dy))
        .lineTo(this.sx(mx), this.sy(my))
        .stroke({ width: Math.max(2, 0.05 * s), color: colorA, alpha: 0.9, cap: 'round' });
      g.moveTo(this.sx(mx), this.sy(my))
        .lineTo(this.sx(mx + dx), this.sy(my + dy))
        .stroke({ width: Math.max(2, 0.05 * s), color: colorB, alpha: 0.9, cap: 'round' });
      const t = pulse * 2 - 1;
      g.circle(this.sx(mx + dx * t), this.sy(my + dy * t), Math.max(1.5, 0.028 * s)).fill({ color: 0xffffff, alpha: 0.95 });
    }
    for (const tower of this.game.towers) {
      if (!tower.trinity) continue;
      const r = (0.215 + 0.008 * pulse) * s;
      const turn = this.clock * 1.2;
      for (let i = 0; i < 3; i++) {
        const from = turn + (i * 2 * Math.PI) / 3;
        g.moveTo(this.sx(tower.x) + r * Math.cos(from), this.sy(tower.y) + r * Math.sin(from))
          .arc(this.sx(tower.x), this.sy(tower.y), r, from, from + 1.2)
          .stroke({ width: Math.max(1.2, 0.018 * s), color: 0xffffff, alpha: 0.8 });
      }
    }
  }

  /** Banner, damage flash, fireworks and the breathing of the base. */
  private updateAmbience(dt: number): void {
    const { layout, game } = this;
    const banner = this.banner;
    if (banner.life > 0) {
      banner.life -= dt;
      const k = 1 - banner.life / banner.total;
      this.bannerText.visible = banner.life > 0;
      this.bannerText.alpha = k < 0.12 ? k / 0.12 : k > 0.7 ? Math.max(0, (1 - k) / 0.3) : 1;
      this.bannerText.scale.set(0.9 + 0.2 * k);
    }

    this.flash = Math.max(0, this.flash - dt * 1.8);
    const danger = game.lives <= 3 && game.playing ? 0.25 + 0.2 * Math.sin(this.clock * 6) : 0;
    const frame = Math.max(this.flash, danger);
    const g = this.frameFlash.clear();
    if (frame > 0.01) {
      for (let i = 0; i < 6; i++) {
        const inset = i * Math.max(4, layout.width * 0.008);
        g.rect(inset, inset, layout.width - 2 * inset, layout.hudTop - 2 * inset).stroke({
          width: Math.max(4, layout.width * 0.008),
          color: 0xff1a1a,
          alpha: frame * 0.5 * (1 - i / 6),
        });
      }
    }

    if (this.fireworks > 0) {
      this.fireworks -= dt;
      this.fireworkTimer -= dt;
      if (this.fireworkTimer <= 0) {
        this.fireworkTimer = 0.18 + Math.random() * 0.2;
        const x = (0.1 + 0.8 * Math.random()) * game.grid.width * CELL;
        const y = (0.15 + 0.7 * Math.random()) * game.grid.height * CELL;
        const color = FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)];
        this.effects.burst(x, y, color, 34, { speed: 2.2, life: 0.9, size: 0.1, drag: 3 });
        this.effects.ring(x, y, color, 0.05, 0.8, 0.6);
      }
    }

    const breath = 1 + 0.06 * Math.sin(this.clock * 2.4);
    const k = (TOWER_SCALE * layout.scale) / TOWER_PPU;
    this.goal.scale.set(k * breath);
    this.spawner.scale.set(k * (game.spawner.waiting ? 1 : 1 + 0.1 * Math.sin(this.clock * 9)));
  }

  private shakeOffset(): number {
    const t = this.clock - this.shake.start;
    const { duration, seed } = this.shake;
    if (t < 0 || t > duration * (4 / 3)) return 0;
    const noise = (time: number) =>
      0.16 * Math.sin(seed + time * 31) + 0.1 * Math.sin(seed * 1.7 + time * 53) + 0.06 * Math.sin(time * 87);
    if (t <= duration) return noise(t) - noise(0);
    // Stabilisation: glide back to rest.
    return (noise(duration) - noise(0)) * (1 - (t - duration) / (duration / 3));
  }

  private updateTiles(dt: number): void {
    const grid = this.game.grid;
    // Tiles under a plasma-boosted tower keep pulsing.
    for (const cell of grid.cells) {
      const state = this.tileStates[cell.index];
      const boosted = cell.tower !== null && cell.tower.plasmaBoost > 0;
      if (boosted && !(state.pulse && state.pulse.endless)) {
        state.animating = true;
        state.pulse = { color: damageTypeColor('plasma'), alpha: 0.7, timer: 0, duration: 2, left: 0, endless: true };
      } else if (!boosted && state.pulse && state.pulse.endless) {
        state.pulse = null;
        state.animating = false;
        state.r = state.g = state.b = 1;
        state.a = TILE_ALPHA;
      }
    }
    for (const cell of grid.cells) {
      const state = this.tileStates[cell.index];
      const s = this.tileSprites[cell.index];
      if (cell.tile !== 'normal') {
        s.tint = toHex(tileTypeColor(cell.tile));
        s.alpha = 1;
        continue;
      }
      if (state.animating) {
        const pulse = state.pulse;
        if (!pulse) {
          const k = Math.min(1, dt / TILE_FADE_TIME);
          state.r += (1 - state.r) * k;
          state.g += (1 - state.g) * k;
          state.b += (1 - state.b) * k;
          state.a += (TILE_ALPHA - state.a) * k;
        } else {
          pulse.timer = (pulse.timer + dt / pulse.duration) % 1;
          const t = pulse.timer;
          state.r = pulse.color.r + (1 - pulse.color.r) * t;
          state.g = pulse.color.g + (1 - pulse.color.g) * t;
          state.b = pulse.color.b + (1 - pulse.color.b) * t;
          state.a = pulse.alpha + (TILE_ALPHA - pulse.alpha) * t;
          if (!pulse.endless) {
            pulse.left -= dt;
            if (pulse.left <= 0) {
              state.pulse = null;
              state.animating = false;
              state.r = state.g = state.b = 1;
              state.a = TILE_ALPHA;
            }
          }
        }
      }
      s.tint = toHex(state);
      s.alpha = state.a;
    }
  }

  private createTowerView(tower: Tower): TowerView {
    const root = new Container();
    const pair = neonPair(damageTypeColor(tower.damageType));
    const glow = sprite(`tower-${tower.type}_${tower.level}-glow`, true);
    glow.tint = toHex(pair.glow);
    const center = sprite(`tower-${tower.type}_${tower.level}`);
    center.tint = toHex(pair.core);
    let wave: Sprite | null = null;
    if (tower.type === 'square') {
      wave = sprite('tower-range-square');
      wave.tint = toHex(pair.glow);
      wave.alpha = 0;
      this.underLayer.addChild(wave);
    }
    let charge: Sprite | null = null;
    let ring: Sprite | null = null;
    if (tower.damageType === 'ion') {
      charge = new Sprite(tex('neon-line'));
      charge.anchor.set(0, 0.5);
      charge.visible = false;
      ring = sprite('tower-range');
      ring.visible = false;
      this.barsLayer.addChild(ring, charge);
    }
    root.addChild(glow, center);
    root.position.set(this.sx(tower.x), this.sy(tower.y));
    this.towersLayer.addChild(root);
    const pips = new Graphics();
    this.barsLayer.addChild(pips);
    const view: TowerView = {
      root,
      glow,
      center,
      wave,
      wavePhase: 0,
      spin: 0,
      charge,
      ring,
      pips,
      heading: tower.aim,
      level: 0,
    };
    return view;
  }

  /** One small dot per level, under the tower. */
  private drawPips(tower: Tower, view: TowerView): void {
    const s = this.layout.scale;
    const g = view.pips.clear();
    const gap = 0.055 * s;
    const y = this.sy(tower.y - 0.165);
    const x0 = this.sx(tower.x) - ((tower.level - 1) * gap) / 2;
    for (let i = 0; i < tower.level; i++) g.circle(x0 + i * gap, y, Math.max(1.2, 0.016 * s));
    g.fill({ color: 0xffffff, alpha: 0.9 });
  }

  private destroyTowerView(view: TowerView): void {
    view.root.destroy({ children: true });
    view.wave?.destroy();
    view.charge?.destroy();
    view.ring?.destroy();
    view.pips.destroy();
  }

  private updateTowers(simDt: number, realDt: number): void {
    const game = this.game;
    const s = this.layout.scale;
    const live = new Set(game.towers);
    for (const [tower, view] of this.towerViews) {
      if (!live.has(tower)) {
        this.destroyTowerView(view);
        this.towerViews.delete(tower);
      }
    }
    const idle = 0.9 + 0.1 * Math.cos((this.clock * 2 * Math.PI) / 1.2);
    for (const tower of game.towers) {
      let view = this.towerViews.get(tower);
      if (!view) {
        view = this.createTowerView(tower);
        this.towerViews.set(tower, view);
      }
      if (view.level !== tower.level) {
        view.level = tower.level;
        this.drawPips(tower, view);
        view.glow.texture = tex(`tower-${tower.type}_${tower.level}-glow`);
        view.center.texture = tex(`tower-${tower.type}_${tower.level}`);
      }
      const x = this.sx(tower.x);
      const y = this.sy(tower.y);
      let k = (TOWER_SCALE * s) / TOWER_PPU;
      const since = game.time - tower.lastShot;
      if (tower.type !== 'square' && since >= 0 && since < 1 / 6) k *= 1 - 0.2 * Math.sin(Math.PI * since * 6);
      // Towers pop in when built and bounce when upgraded.
      k *= easeOutBack((game.time - tower.builtAt) / 0.3 + (game.playing ? 0 : 1));
      const bounce = game.time - tower.upgradedAt;
      if (bounce >= 0 && bounce < 0.35) k *= 1 + 0.25 * Math.sin((Math.PI * bounce) / 0.35);
      view.root.scale.set(k);
      if (tower.type === 'triangle') {
        // Turn smoothly towards the target; the sprite points up at rest.
        let delta = ((tower.aim - view.heading + 540) % 360) - 180;
        if (Math.abs(delta) < 0.5 || !game.playing) delta = tower.aim - view.heading;
        view.heading += delta * Math.min(1, realDt * 14);
        view.root.rotation = (-(view.heading - 90) * Math.PI) / 180;
      }
      view.glow.alpha = idle;

      if (view.wave) {
        if (tower.attacking) {
          view.wavePhase = (view.wavePhase + simDt) % 1;
          view.spin += simDt * (Math.PI / 2 / 0.75);
          const p = view.wavePhase;
          const grow = p < 2 / 3 ? 0.1 + 0.5 * Math.sin(((p * 3) / 2) * (Math.PI / 2)) : 0.6;
          const alpha = p < 0.683 ? (0.6 * p) / 0.683 : p < 0.867 ? 0.6 : (0.6 * (1 - p)) / 0.133;
          view.wave.position.set(x, y);
          view.wave.scale.set((grow * game.towerCellRange(tower) * TOWER_SCALE * s) / PPU);
          view.wave.alpha = alpha;
        } else {
          view.wavePhase = 0;
          view.spin = 0;
          view.wave.alpha = 0;
        }
        view.root.rotation = -view.spin;
      }

      if (view.charge && view.ring) {
        const ratio = tower.charge / game.maxCharge(tower);
        view.charge.visible = tower.charge > 0;
        if (view.charge.visible) {
          const half = (CELL / 2) * TOWER_SCALE * s;
          view.charge.position.set(x - half, y + half);
          view.charge.scale.set(Math.max(1, ratio * CELL * TOWER_SCALE * s), (2 * TOWER_SCALE * s) / PPU);
          view.charge.alpha = Math.min(1, ratio + 0.3);
        }
        const ring = game.chargingRing(tower);
        view.ring.visible = ring > 0;
        if (view.ring.visible) {
          view.ring.position.set(x, y);
          view.ring.scale.set((ring * TOWER_SCALE * s) / PPU);
        }
      }
    }
  }

  private updateEnemies(): void {
    const game = this.game;
    const s = this.layout.scale;
    const live = new Set(game.enemies);
    for (const [enemy, view] of this.enemyViews) {
      if (!live.has(enemy)) {
        view.root.destroy({ children: true });
        view.bar.destroy();
        this.enemyViews.delete(enemy);
      }
    }
    for (const enemy of game.enemies) {
      let view = this.enemyViews.get(enemy);
      if (!view) {
        const root = new Container();
        const glow = sprite(`enemy-${enemy.type}-glow`, true);
        const center = sprite(`enemy-${enemy.type}-center${enemy.boss || enemy.mega ? '-boss' : ''}`);
        root.addChild(glow, center);
        let shield: Sprite | null = null;
        if (enemy.type === 'circle') {
          shield = sprite('enemy-circle-shield');
          shield.tint = SHIELD_TINT;
          root.addChild(shield);
        }
        const bar = new Sprite(tex('health-bar'));
        bar.anchor.set(0, 0.5);
        this.enemiesLayer.addChild(root);
        this.barsLayer.addChild(bar);
        view = { root, glow, center, shield, bar };
        this.enemyViews.set(enemy, view);
      }
      const x = this.sx(enemy.x);
      const y = this.sy(enemy.y);
      const k = (enemy.scale * s) / PPU;
      view.root.position.set(x, y);
      view.root.scale.set(k * easeOutBack((game.time - enemy.born) / 0.3));
      let angle = enemy.angle;
      if (enemy.spin >= 0) angle += 360 * Math.sin((enemy.spin * Math.PI) / 2);
      const rotation = (-angle * Math.PI) / 180;
      view.glow.rotation = view.center.rotation = rotation;

      const colors = this.enemyColors(enemy);
      view.glow.tint = toHex(colors.glow);
      view.center.tint = toHex(colors.core);

      if (view.shield) {
        const ratio = Math.min(1, Math.max(0, enemy.shield / enemy.shieldMax));
        view.shield.visible = ratio > 0;
        view.shield.scale.set(ratio);
      }
      view.bar.visible = enemy.healthBarShown;
      if (view.bar.visible) {
        const lift = Math.max(0.15, enemy.scale * 0.5 + 0.02);
        view.bar.position.set(this.sx(enemy.x - 0.35 * enemy.scale - 0.045), this.sy(enemy.y + lift));
        view.bar.scale.set(Math.max(0, enemy.hp / enemy.maxHp) * 0.7 * k, k);
      }
    }
  }

  /** Enemies flash with the colour of the projectile that hit them. */
  private enemyColors(enemy: Enemy): { core: Rgb; glow: Rgb } {
    const flash = enemy.flash;
    if (flash && this.game.time <= flash.start + 1.3) {
      const progress = this.game.time - flash.start + 0.3;
      const glow = withSaturation(lerpRgb(flash.color, ENEMY_COLOR, progress), 1);
      return { glow, core: withSaturation(glow, Math.max(0, 0.75 - progress / 2)) };
    }
    return neonPair(ENEMY_COLOR);
  }

  private updateShots(simDt: number): void {
    const game = this.game;
    const s = this.layout.scale;

    while (this.bulletPool.length < game.bullets.length) {
      const b = sprite('bullet');
      this.shotsLayer.addChild(b);
      this.bulletPool.push(b);
    }
    this.bulletPool.forEach((view, i) => {
      const bullet = game.bullets[i];
      view.visible = bullet !== undefined;
      if (!bullet) return;
      view.position.set(this.sx(bullet.x), this.sy(bullet.y));
      view.scale.set((bullet.scale * s) / PPU);
      view.tint = toHex(bullet.color);
      if (simDt > 0) {
        this.effects.burst(bullet.x, bullet.y, bullet.color, 1, {
          speed: 0.08,
          life: 0.22,
          size: 0.05 * bullet.scale,
        });
      }
    });

    while (this.laserPool.length < game.lasers.length) {
      const glow = new Sprite(tex('neon-line-glow'));
      const core = new Sprite(tex('neon-line'));
      glow.anchor.set(0, 0.5);
      core.anchor.set(0, 0.5);
      glow.blendMode = 'add';
      this.shotsLayer.addChild(glow, core);
      this.laserPool.push({ glow, core });
    }
    this.laserPool.forEach((view, i) => {
      const laser = game.lasers[i];
      view.glow.visible = view.core.visible = laser !== undefined;
      if (!laser) return;
      const pair = neonPair(laser.color);
      const length = laser.length * s;
      // The sprite is 16 px tall for a collision box of 8 px.
      const thickness = (laser.width * 2 * s) / 16;
      for (const part of [view.glow, view.core]) {
        part.position.set(this.sx(laser.x), this.sy(laser.y));
        part.rotation = (-laser.angle * Math.PI) / 180;
        part.scale.set(length, thickness);
      }
      view.glow.tint = toHex(pair.glow);
      view.core.tint = toHex(pair.core);
    });
  }

  private updateRangeAndGhost(selected: Tower | null, ghost: Ghost | null): void {
    const game = this.game;
    const s = this.layout.scale;
    this.rangeCircle.visible = this.rangeSquare.visible = false;
    this.ghostSprite.visible = this.ghostTile.visible = false;

    const showRange = (type: TowerType, x: number, y: number, cellRange: number, color: Rgb) => {
      const view = type === 'square' ? this.rangeSquare : this.rangeCircle;
      view.visible = true;
      view.position.set(this.sx(x), this.sy(y));
      view.width = view.height = game.displayedRange(cellRange) * 2 * s;
      view.tint = toHex(color);
    };

    if (ghost && ghost.cell) {
      const x = game.grid.centerX(ghost.cell);
      const y = game.grid.centerY(ghost.cell);
      if (ghost.kind === 'tower') {
        const pair = neonPair(damageTypeColor(game.damageType));
        const boost = ghost.cell.tile === 'rangeBooster' ? 1 : 0;
        showRange(ghost.type, x, y, TOWER_LEVELS[ghost.type][0].cellRange + boost, pair.core);
        this.ghostSprite.texture = tex(`tower-${ghost.type}_1`);
        this.ghostSprite.visible = true;
        this.ghostSprite.position.set(this.sx(x), this.sy(y));
        this.ghostSprite.scale.set(s / TOWER_PPU);
        this.ghostSprite.tint = ghost.valid ? toHex(pair.core) : 0x777777;
        this.ghostSprite.alpha = ghost.valid ? 0.5 : 0.3;
      } else {
        this.ghostTile.visible = true;
        this.ghostTile.position.set(this.sx(x), this.sy(y));
        this.ghostTile.scale.set((0.1954 * s) / PPU);
        this.ghostTile.tint = toHex(tileTypeColor(ghost.booster === 'damage' ? 'damageBooster' : 'rangeBooster'));
        this.ghostTile.alpha = ghost.valid ? 1 : 0.35;
      }
    } else if (selected) {
      const pair = neonPair(damageTypeColor(selected.damageType));
      showRange(selected.type, selected.x, selected.y, game.towerCellRange(selected), pair.glow);
    }
  }

  // ------------------------------------------------------------ tower menu

  private updateMenu(selected: Tower | null): void {
    const game = this.game;
    const signature = selected ? `${selected.level}|${this.game.towerBonuses(selected).join(',')}` : '';
    if (selected !== this.menuFor || signature !== this.menuSignature) {
      this.menuSignature = signature;
      this.buildMenu(selected);
    }
    if (!selected) return;
    if (this.upgradeIcon && this.upgradeLabel) {
      const alpha = game.canUpgrade(selected) ? 1 : 0.3;
      this.upgradeIcon.alpha = alpha;
      this.upgradeLabel.alpha = alpha;
    }
    if (this.dpsLabel) {
      const dps = Math.round(game.towerDps(selected) * 100) / 100;
      const text = `${dps} ${game.towerDpsLabel(selected)}`;
      if (this.dpsLabel.text !== text) this.dpsLabel.text = text;
    }
  }

  private buildMenu(tower: Tower | null): void {
    this.menu.removeChildren().forEach((child) => child.destroy({ children: true }));
    this.menuFor = tower;
    this.upgradeHit = this.sellHit = null;
    this.upgradeIcon = this.upgradeLabel = this.dpsLabel = null;
    if (!tower) return;

    const { layout } = this;
    // One "menu unit" is the tower's own unit, enlarged on small screens so
    // the buttons stay easy to touch.
    const m = Math.max(TOWER_SCALE * layout.scale, 105);
    const half = 0.75 * m;
    const cx = Math.min(layout.width - half - 4, Math.max(half + 4, this.sx(tower.x)));
    const cy = Math.max(0.75 * m, this.sy(tower.y));
    const size = 0.4 * m;
    const font = { fontFamily: 'Exo', fill: 0xffffff };
    const backdrop = (x: number, y: number, w: number, h: number) => {
      this.menu.addChild(new Graphics().rect(x, y, w, h).fill({ color: 0x000000, alpha: 0.745 }));
    };
    const button = (x: number, color: number, flipped: boolean, label: string): { icon: Sprite; text: Text } => {
      backdrop(x - size / 2, cy - size / 2, size, size + 0.22 * m);
      const icon = sprite('tower-upgrade-button');
      icon.position.set(x, cy);
      icon.width = icon.height = size * 0.92;
      if (flipped) icon.rotation = Math.PI;
      icon.tint = color;
      const text = new Text({ text: label, style: { ...font, fontSize: 0.16 * m } });
      text.anchor.set(0.5, 0);
      text.position.set(x, cy + size / 2);
      this.menu.addChild(icon, text);
      return { icon, text };
    };

    if (tower.level < MAX_TOWER_LEVEL) {
      const x = cx - 0.55 * m;
      const glow = neonPair(damageTypeColor(tower.damageType)).glow;
      const { icon, text } = button(x, toHex(glow), false, `$${Math.floor(tower.upgradeCost)}`);
      this.upgradeIcon = icon;
      this.upgradeLabel = text;
      this.upgradeHit = { x: x - size / 2, y: cy - size / 2, w: size, h: size + 0.22 * m };
    }
    const sellX = cx + 0.55 * m;
    button(sellX, 0xff0000, true, 'Sell');
    this.sellHit = { x: sellX - size / 2, y: cy - size / 2, w: size, h: size + 0.22 * m };

    backdrop(cx - 0.6 * m, cy - 0.63 * m, 1.2 * m, 0.3 * m);
    this.dpsLabel = new Text({ text: '', style: { ...font, fontSize: 0.18 * m } });
    this.dpsLabel.anchor.set(0.5);
    this.dpsLabel.position.set(cx, cy - 0.48 * m);
    this.menu.addChild(this.dpsLabel);

    // What the tower gets from its neighbours and its tile.
    const bonuses = this.game.towerBonuses(tower);
    if (bonuses.length > 0) {
      const lineHeight = 0.19 * m;
      const top = cy + size / 2 + 0.3 * m;
      backdrop(cx - 0.8 * m, top - 0.04 * m, 1.6 * m, bonuses.length * lineHeight + 0.08 * m);
      bonuses.forEach((line, i) => {
        const text = new Text({ text: line, style: { ...font, fontSize: 0.14 * m, fill: 0xbfe9ff } });
        text.anchor.set(0.5, 0);
        text.position.set(cx, top + i * lineHeight);
        this.menu.addChild(text);
      });
    }
  }
}
