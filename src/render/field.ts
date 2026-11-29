import { AdvancedBloomFilter, RGBSplitFilter, ShockwaveFilter } from 'pixi-filters';
import { Container, type Filter, Graphics, Rectangle, Sprite, Text, Texture } from 'pixi.js';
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
  type Evolution,
  type GameEvent,
  type Rgb,
  type Tower,
  type TowerType,
} from '../sim/types';
import { ABILITIES, LANCE, TOWER_LEVELS, TOWER_SCALE, WARDEN } from '../sim/values';
import { PPU, TOWER_PPU, loadArt, tex } from './assets';
import { Effects } from './effects';
import { type Layout, worldToScreenX, worldToScreenY } from './layout';

export type Ghost =
  | { kind: 'tower'; type: TowerType; cell: Cell | null; valid: boolean; paths: Cell[][] | null }
  | { kind: 'booster'; booster: BoosterKind; cell: Cell | null; valid: boolean }
  | { kind: 'lance'; x: number; y: number };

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
  ornament: Graphics;
  /** Smoothed heading of an aiming tower, in degrees. */
  heading: number;
  signature: string;
}

interface EnemyView {
  root: Container;
  glow: Sprite;
  center: Sprite;
  shield: Sprite | null;
  bar: Sprite;
  barBack: Sprite;
}

const TILE_ALPHA = 0.15;
const TILE_FADE_TIME = 0.6;
const SHIELD_TINT = toHex(rgb(0.966, 1, 0.75));
const GOLD = 0xffe066;
const PATH_COLOR = toHex(rgb(1, 0.38, 0.38));
const HEAL_COLOR = rgb(0.3, 1, 0.45);
const ICE = rgb(0.6, 0.95, 1);
const AMBER = rgb(1, 0.72, 0.2);
const WHITE = rgb(1, 1, 1);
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

/** Draws the battle: backdrop, tiles, towers, enemies, projectiles and every effect. */
export class FieldView {
  /** Illustrated backdrop, under everything and outside the bloom. */
  readonly back = new Container();
  /** Everything that glows; a bloom filter is applied on top. */
  readonly world = new Container();
  /** Crisp elements drawn above the bloom: figures, banner, damage frame. */
  readonly overlay = new Container();

  private layout!: Layout;
  private readonly effects = new Effects();
  private readonly backdrop = new Sprite(Texture.EMPTY);
  private readonly shade = new Graphics();
  private readonly gridLines = new Graphics();
  private readonly tilesLayer = new Container();
  private readonly pathGraphics = new Graphics();
  private readonly underLayer = new Container();
  private readonly auraGraphics = new Graphics();
  private readonly border = new Graphics();
  private readonly linkGraphics = new Graphics();
  private readonly marksLayer = new Container();
  private readonly towersLayer = new Container();
  private readonly enemiesLayer = new Container();
  private readonly shotsLayer = new Container();
  private readonly barsLayer = new Container();
  private readonly frameFlash = new Graphics();
  private readonly whiteFlash = new Graphics();
  private readonly bannerText = new Text({ text: '', style: { fontFamily: 'Exo', fontSize: 48, fill: 0xffffff, letterSpacing: 6 } });
  private readonly bannerSub = new Text({ text: '', style: { fontFamily: 'Exo', fontSize: 20, fill: 0xffffff, letterSpacing: 3 } });

  private tileSprites: Sprite[] = [];
  private tileStates: TileState[] = [];
  private readonly towerViews = new Map<Tower, TowerView>();
  private readonly enemyViews = new Map<Enemy, EnemyView>();
  private readonly bulletPool: Sprite[] = [];
  private readonly laserPool: { glow: Sprite; core: Sprite }[] = [];
  private readonly beamPool: { glow: Sprite; core: Sprite; life: number }[] = [];

  private readonly goal = new Container();
  private spawners: Container[] = [];
  private readonly rangeCircle = sprite('tower-range');
  private readonly rangeSquare = sprite('tower-range-square');
  private readonly ghostSprite = new Sprite();
  private readonly ghostTile = sprite('tile');
  private bossTexture: Texture | null = null;

  private readonly bloom = new AdvancedBloomFilter({ threshold: 0.3, bloomScale: 0.85, brightness: 1, blur: 5, quality: 5 });
  private readonly split = new RGBSplitFilter({ red: { x: 0, y: 0 }, green: { x: 0, y: 0 }, blue: { x: 0, y: 0 } });
  private readonly shock = new ShockwaveFilter({ amplitude: 26, wavelength: 140, speed: 900, radius: 900, brightness: 1.15 });
  private effectsOn = true;
  private glitch = 0;
  private shockTime = -1;

  private clock = 0;
  private shake = { start: -10, duration: 0, seed: 0 };
  private banner = { life: 0, total: 1 };
  private flash = 0;
  private white = 0;
  private fireworks = 0;
  private fireworkTimer = 0;
  private backdropName = '';

  constructor(private readonly game: Game) {
    this.backdrop.anchor.set(0.5);
    this.back.addChild(this.backdrop, this.shade);
    this.world.addChild(
      this.gridLines,
      this.tilesLayer,
      this.pathGraphics,
      this.underLayer,
      this.auraGraphics,
      this.border,
      this.linkGraphics,
      this.marksLayer,
      this.towersLayer,
      this.enemiesLayer,
      this.shotsLayer,
      this.effects.glow,
      this.barsLayer,
    );
    this.applyFilters();

    const goalGlow = sprite('tower-circle_1-glow', true);
    this.goal.addChild(goalGlow, sprite('tower-circle_1'));
    this.marksLayer.addChild(this.goal);

    this.ghostSprite.anchor.set(0.5);
    this.rangeCircle.visible = this.rangeSquare.visible = false;
    this.ghostSprite.visible = this.ghostTile.visible = false;
    this.underLayer.addChild(this.rangeCircle, this.rangeSquare, this.ghostTile);
    this.shotsLayer.addChild(this.ghostSprite);

    this.bannerText.anchor.set(0.5);
    this.bannerSub.anchor.set(0.5);
    this.bannerText.visible = this.bannerSub.visible = false;
    this.overlay.addChild(this.effects.crisp, this.frameFlash, this.whiteFlash, this.bannerText, this.bannerSub);

    void loadArt('boss-meridian').then((texture) => {
      this.bossTexture = texture;
    });
  }

  /** The costly glow and distortion passes; slow devices can do without them. */
  setEffects(enabled: boolean): void {
    this.effectsOn = enabled;
    this.applyFilters();
  }

  private applyFilters(): void {
    const filters: Filter[] = [];
    if (this.effectsOn) {
      filters.push(this.bloom);
      if (this.glitch > 0) filters.push(this.split);
      if (this.shockTime >= 0) filters.push(this.shock);
    }
    this.world.filters = filters;
  }

  /** Illustration shown behind the grid; `fallback` is used when the first one does not exist. */
  setBackdrop(name: string, fallback?: string): void {
    if (name === this.backdropName) return;
    this.backdropName = name;
    void loadArt(name)
      .then((texture) => texture ?? (fallback ? loadArt(fallback) : null))
      .then((texture) => {
        if (!texture || this.backdropName !== name) return;
        this.backdrop.texture = texture;
        this.placeBackdrop();
      });
  }

  private placeBackdrop(): void {
    if (!this.layout || this.backdrop.texture === Texture.EMPTY) return;
    const { width, height } = this.layout;
    const t = this.backdrop.texture;
    this.backdrop.scale.set(Math.max(width / t.width, height / t.height) * 1.06);
    this.backdrop.position.set(width / 2, height / 2);
    this.backdrop.alpha = 0.75;
  }

  // ---------------------------------------------------------------- layout

  /** Call after a resize or when another map is loaded. */
  setLayout(layout: Layout): void {
    this.layout = layout;
    this.world.filterArea = new Rectangle(0, 0, layout.width, layout.height);
    this.bloom.blur = Math.max(3, Math.min(8, layout.scale * 0.07));
    this.effects.setLayout(layout);
    this.placeBackdrop();
    this.buildTiles();
    this.drawBorder();
    this.drawGrid();
    const grid = this.game.grid;
    const k = (TOWER_SCALE * layout.scale) / TOWER_PPU;
    this.goal.scale.set(k);
    this.goal.position.set(this.sx(grid.centerX(grid.goal)), this.sy(grid.centerY(grid.goal)));
    for (const s of this.spawners) s.destroy({ children: true });
    this.spawners = grid.starts.map((start) => {
      const c = new Container();
      const glow = sprite('tower-circle_1-glow', true);
      glow.tint = 0xff0000;
      const core = sprite('tower-circle_2');
      core.tint = toHex(rgb(1, 0.772, 0.772));
      c.addChild(glow, core);
      c.scale.set(k);
      c.position.set(this.sx(grid.centerX(start)), this.sy(grid.centerY(start)));
      this.marksLayer.addChild(c);
      return c;
    });
    for (const view of this.towerViews.values()) this.destroyTowerView(view);
    this.towerViews.clear();
    this.bannerText.style.fontSize = Math.max(24, Math.min(layout.width * 0.085, layout.height * 0.12));
    this.bannerSub.style.fontSize = Math.max(12, Math.min(layout.width * 0.03, layout.height * 0.04));
    const mapCentreY = layout.originY + (layout.mapHeight * CELL * layout.scale) / 2;
    this.bannerText.position.set(layout.width / 2, mapCentreY - layout.height * 0.03);
    this.bannerSub.position.set(layout.width / 2, mapCentreY + layout.height * 0.07);
    this.whiteFlash.clear().rect(0, 0, layout.width, layout.height).fill(0xffffff);
    this.whiteFlash.alpha = 0;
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
  reset(): void {
    this.tileStates = [];
    this.effects.clear();
    this.fireworks = 0;
    this.banner.life = 0;
    this.bannerText.visible = this.bannerSub.visible = false;
    this.flash = this.white = 0;
    this.glitch = 0;
    this.shockTime = -1;
    this.applyFilters();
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
    // A dark plate under the playfield keeps it readable over the illustration.
    this.shade
      .clear()
      .rect(0, 0, this.layout.width, this.layout.height)
      .fill({ color: 0x000000, alpha: 0.35 })
      .rect(x, y, w, h)
      .fill({ color: 0x000000, alpha: 0.5 });
  }

  /** A faint grid across the whole screen, as if the map went on for ever. */
  private drawGrid(): void {
    const { width, height, scale, originX, originY } = this.layout;
    const cell = CELL * scale;
    const g = this.gridLines.clear();
    for (let x = originX % cell; x < width; x += cell) g.moveTo(x, 0).lineTo(x, height);
    for (let y = originY % cell; y < height; y += cell) g.moveTo(0, y).lineTo(width, y);
    g.stroke({ width: 1, color: 0xffffff, alpha: 0.04 });
  }

  /** A big message across the field: "WAVE 3", "BOSS"... */
  showBanner(label: string, color: Rgb, sub = '', seconds = 1.9): void {
    this.bannerText.text = label;
    this.bannerSub.text = sub;
    this.bannerText.tint = toHex(withSaturation(color, 0.35));
    this.bannerSub.tint = toHex(withSaturation(color, 0.2));
    this.banner = { life: seconds, total: seconds };
  }

  /** Celebration: bursts all over the map for a few seconds. */
  celebrate(seconds: number): void {
    this.fireworks = seconds;
  }

  /** A short colour-split glitch over the whole field. */
  private startGlitch(seconds: number): void {
    this.glitch = Math.max(this.glitch, seconds);
    this.applyFilters();
  }

  private startShock(x: number, y: number): void {
    if (!this.effectsOn) return;
    this.shock.center = { x: this.sx(x), y: this.sy(y) };
    this.shockTime = 0;
    this.applyFilters();
  }

  // ---------------------------------------------------------------- events

  handleEvent(event: GameEvent): void {
    const fx = this.effects;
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
          state.pulse = { color: event.color, alpha: event.alpha, timer: 0, duration: event.duration, left: event.duration * event.times, endless: false };
        }
        break;
      case 'hit':
        fx.burst(event.x, event.y, event.color, 4, { speed: 0.9, life: 0.25, size: 0.07 });
        break;
      case 'enemyDied': {
        const big = event.scale / 0.3;
        const huge = event.mega || event.final;
        fx.burst(event.x, event.y, ENEMY_COLOR, event.final ? 140 : event.mega ? 70 : Math.round(10 + 6 * big), {
          speed: huge ? 2.8 : 1.1 + 0.4 * big,
          life: huge ? 1.2 : 0.55,
          size: huge ? 0.16 : 0.09,
        });
        fx.ring(event.x, event.y, ENEMY_COLOR, 0.05, huge ? 1.8 : 0.2 + 0.2 * big, huge ? 0.8 : 0.4);
        if (huge) {
          fx.ring(event.x, event.y, WHITE, 0.05, 3, 1.1, 0.05);
          this.startShock(event.x, event.y);
          this.startGlitch(event.final ? 1.2 : 0.35);
          this.white = event.final ? 0.9 : 0.25;
        }
        if (event.bounty > 0) fx.floater(event.x, event.y, `+${event.bounty}`, GOLD, huge ? 1.6 : 1);
        break;
      }
      case 'enemySpawned':
        if (event.enemy.mega || event.enemy.final) {
          fx.ring(event.enemy.x, event.enemy.y, ENEMY_COLOR, 0.1, 1.6, 0.9, 0.08);
          this.startGlitch(event.enemy.final ? 0.9 : 0.4);
        }
        break;
      case 'built': {
        const color = damageTypeColor(event.tower.damageType);
        fx.ring(event.tower.x, event.tower.y, color, 0.1, 0.5, 0.35);
        fx.burst(event.tower.x, event.tower.y, color, 10, { speed: 0.9, life: 0.4 });
        break;
      }
      case 'upgraded': {
        const color = damageTypeColor(event.tower.damageType);
        fx.ring(event.tower.x, event.tower.y, color, 0.1, 0.7, 0.5);
        fx.ring(event.tower.x, event.tower.y, WHITE, 0.05, 0.45, 0.35, 0.02);
        fx.burst(event.tower.x, event.tower.y, color, 18, { speed: 1.4, life: 0.6, angle: Math.PI / 2, spread: 1.6 });
        break;
      }
      case 'evolved': {
        const color = damageTypeColor(event.tower.damageType);
        for (let i = 0; i < 3; i++) fx.ring(event.tower.x, event.tower.y, i === 1 ? WHITE : color, 0.05, 0.6 + 0.5 * i, 0.5 + 0.2 * i, 0.05);
        fx.burst(event.tower.x, event.tower.y, color, 46, { speed: 2.2, life: 0.9, size: 0.11 });
        fx.burst(event.tower.x, event.tower.y, WHITE, 16, { speed: 1.2, life: 0.7 });
        this.white = Math.max(this.white, 0.18);
        break;
      }
      case 'sold':
        fx.burst(event.x, event.y, event.color, 14, { speed: 1, life: 0.45 });
        fx.floater(event.x, event.y, `+${event.amount}`, GOLD);
        break;
      case 'healed':
        fx.ring(event.x, event.y, HEAL_COLOR, 0.1, 0.6, 0.5);
        break;
      case 'ionBurst': {
        const color = damageTypeColor('ion');
        fx.ring(event.x, event.y, color, 0.1, event.shape === 'square' ? 0.75 : 0.5, 0.45, 0.06);
        fx.burst(event.x, event.y, color, 26, { speed: 2, life: 0.5 });
        break;
      }
      case 'quake':
        fx.ring(event.x, event.y, WHITE, 0.1, event.radius * 1.25, 0.35, 0.06);
        fx.burst(event.x, event.y, WHITE, 10, { speed: 1.6, life: 0.3 });
        break;
      case 'lifeLost':
        this.flash = 1;
        this.startGlitch(0.3);
        fx.ring(event.x, event.y, ENEMY_COLOR, 0.1, 1.2, 0.6, 0.07);
        fx.burst(event.x, event.y, ENEMY_COLOR, 24, { speed: 1.8, life: 0.6 });
        break;
      case 'aegisBlock':
        fx.ring(event.x, event.y, AMBER, 0.05, 0.5, 0.4, 0.05);
        fx.burst(event.x, event.y, AMBER, 14, { speed: 1.4, life: 0.4 });
        break;
      case 'waveStarted':
        for (const start of this.game.grid.starts) {
          fx.ring(this.game.grid.centerX(start), this.game.grid.centerY(start), ENEMY_COLOR, 0.1, 0.9, 0.7, 0.05);
        }
        break;
      case 'ability':
        this.abilityEffect(event.id, event.x, event.y);
        break;
      case 'lanceImpact':
        this.lanceImpact(event.x, event.y, event.radius);
        break;
      case 'bossPhase':
        for (let i = 0; i < 4; i++) fx.ring(event.x, event.y, i % 2 ? WHITE : ENEMY_COLOR, 0.1, 1 + i * 0.7, 0.6 + 0.2 * i, 0.07);
        fx.burst(event.x, event.y, ENEMY_COLOR, 90, { speed: 3, life: 1, size: 0.14 });
        this.startShock(event.x, event.y);
        this.startGlitch(0.9);
        this.white = 0.4;
        break;
      case 'jammed':
        fx.ring(event.tower.x, event.tower.y, ENEMY_COLOR, 0.5, 0.1, 0.4, 0.05);
        fx.burst(event.tower.x, event.tower.y, ENEMY_COLOR, 12, { speed: 0.8, life: 0.5 });
        break;
      case 'shake':
        if (this.clock > this.shake.start + this.shake.duration * (4 / 3) || event.duration > this.shake.duration) {
          this.shake = { start: this.clock, duration: event.duration, seed: Math.random() * 100 };
        }
        break;
      default:
        break;
    }
  }

  private abilityEffect(id: string, x: number, y: number): void {
    const fx = this.effects;
    const grid = this.game.grid;
    const cx = (grid.width * CELL) / 2;
    const cy = (grid.height * CELL) / 2;
    const reach = Math.hypot(cx, cy) * 1.2;
    if (id === 'overclock') {
      const color = damageTypeColor('ion');
      for (const tower of this.game.towers) {
        fx.ring(tower.x, tower.y, color, 0.05, 0.4, 0.4, 0.04);
        fx.burst(tower.x, tower.y, color, 8, { speed: 1.3, life: 0.5, angle: Math.PI / 2, spread: 1.2 });
      }
      this.white = Math.max(this.white, 0.12);
    } else if (id === 'stasis') {
      for (let i = 0; i < 3; i++) fx.ring(cx, cy, i === 1 ? WHITE : ICE, 0.1, reach * (0.6 + 0.2 * i), 0.7 + 0.15 * i, 0.06);
      for (const enemy of this.game.enemies) fx.burst(enemy.x, enemy.y, ICE, 6, { speed: 0.5, life: 0.6, size: 0.07 });
      this.white = Math.max(this.white, 0.2);
    } else if (id === 'aegis') {
      const gx = grid.centerX(grid.goal);
      const gy = grid.centerY(grid.goal);
      for (let i = 0; i < 3; i++) fx.ring(gx, gy, AMBER, 0.05, 0.7 + 0.25 * i, 0.5 + 0.15 * i, 0.06);
      fx.burst(gx, gy, AMBER, 30, { speed: 1.6, life: 0.7 });
    } else if (id === 'lance') {
      fx.ring(x, y, damageTypeColor('antimatter'), LANCE.radius * 1.6, 0.05, ABILITIES.lance.duration, 0.04);
      fx.ring(x, y, WHITE, LANCE.radius, LANCE.radius * 0.98, ABILITIES.lance.duration, 0.02);
    }
  }

  /** The sky hits the ground: a beam, a shockwave and a storm of sparks. */
  private lanceImpact(x: number, y: number, radius: number): void {
    const fx = this.effects;
    const magenta = damageTypeColor('antimatter');
    const glow = new Sprite(tex('neon-line-glow'));
    const core = new Sprite(tex('neon-line'));
    for (const part of [glow, core]) {
      part.anchor.set(0, 0.5);
      part.rotation = -Math.PI / 2;
      part.position.set(this.sx(x), this.sy(y));
      this.shotsLayer.addChild(part);
    }
    glow.blendMode = 'add';
    glow.tint = toHex(magenta);
    core.tint = 0xffffff;
    this.beamPool.push({ glow, core, life: 0.45 });
    for (let i = 0; i < 4; i++) fx.ring(x, y, i % 2 ? WHITE : magenta, 0.05, radius * (0.8 + 0.5 * i), 0.4 + 0.15 * i, 0.08);
    fx.burst(x, y, magenta, 70, { speed: 3.2, life: 0.8, size: 0.13 });
    fx.burst(x, y, WHITE, 30, { speed: 2, life: 0.6, size: 0.1 });
    this.startShock(x, y);
    this.white = 0.5;
  }

  // ---------------------------------------------------------------- update

  update(simDt: number, realDt: number, selected: Tower | null, ghost: Ghost | null): void {
    this.clock += realDt;
    this.updateTiles(simDt);
    this.updateTowers(simDt, realDt, selected);
    this.updateEnemies();
    this.updateShots(simDt, realDt);
    this.updateRangeAndGhost(selected, ghost);
    const towerGhost = ghost && ghost.kind === 'tower' && ghost.cell ? ghost : null;
    this.drawPaths(towerGhost ? towerGhost.paths : this.game.paths, towerGhost !== null);
    this.drawLinks();
    this.drawAuras(ghost);
    this.updateAmbience(realDt);
    this.effects.update(realDt);
    this.updateFilters(realDt);
    this.world.x = this.shakeOffset() * this.layout.scale;
    // The illustration drifts slowly and shakes a little less than the field: cheap parallax.
    const drift = Math.sin(this.clock * 0.07) * this.layout.width * 0.008;
    this.backdrop.x = this.layout.width / 2 + drift + this.world.x * 0.4;
  }

  private updateFilters(dt: number): void {
    let changed = false;
    if (this.glitch > 0) {
      this.glitch -= dt;
      const k = Math.max(0, this.glitch) * 14;
      const jitter = () => (Math.random() - 0.5) * k;
      this.split.red = { x: jitter() + k * 0.4, y: jitter() * 0.3 };
      this.split.blue = { x: -jitter() - k * 0.4, y: jitter() * 0.3 };
      if (this.glitch <= 0) changed = true;
    }
    if (this.shockTime >= 0) {
      this.shockTime += dt;
      this.shock.time = this.shockTime;
      if (this.shockTime > 1.1) {
        this.shockTime = -1;
        changed = true;
      }
    }
    if (changed) this.applyFilters();
  }

  private shakeOffset(): number {
    const t = this.clock - this.shake.start;
    const { duration, seed } = this.shake;
    if (t < 0 || t > duration * (4 / 3)) return 0;
    const noise = (time: number) =>
      0.16 * Math.sin(seed + time * 31) + 0.1 * Math.sin(seed * 1.7 + time * 53) + 0.06 * Math.sin(time * 87);
    if (t <= duration) return noise(t) - noise(0);
    return (noise(duration) - noise(0)) * (1 - (t - duration) / (duration / 3));
  }

  private updateTiles(dt: number): void {
    const grid = this.game.grid;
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
        s.alpha = cell.tile === 'obstacle' ? 0.9 : 0.75 + 0.2 * Math.sin(this.clock * 3 + cell.index);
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

  // ---------------------------------------------------------------- towers

  private towerSprite(tower: Tower): string {
    return `tower-${tower.type}_${Math.min(tower.level, 4)}`;
  }

  private createTowerView(tower: Tower): TowerView {
    const root = new Container();
    const pair = neonPair(damageTypeColor(tower.damageType));
    const glow = sprite(`${this.towerSprite(tower)}-glow`, true);
    glow.tint = toHex(pair.glow);
    const center = sprite(this.towerSprite(tower));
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
    const ornament = new Graphics();
    ornament.position.copyFrom(root.position);
    this.towersLayer.addChild(ornament);
    this.barsLayer.addChild(pips);
    return { root, glow, center, wave, wavePhase: 0, spin: 0, charge, ring, pips, ornament, heading: tower.aim, signature: '' };
  }

  /** One small dot per level, under the tower; a star once evolved. */
  private drawPips(tower: Tower, view: TowerView): void {
    const s = this.layout.scale;
    const g = view.pips.clear();
    const y = this.sy(tower.y - 0.165);
    if (tower.evolution) {
      const x = this.sx(tower.x);
      const r = 0.035 * s;
      g.star(x, y, 4, r, r * 0.4).fill({ color: GOLD, alpha: 1 });
      return;
    }
    const gap = 0.055 * s;
    const x0 = this.sx(tower.x) - ((tower.level - 1) * gap) / 2;
    for (let i = 0; i < tower.level; i++) g.circle(x0 + i * gap, y, Math.max(1.2, 0.016 * s));
    g.fill({ color: 0xffffff, alpha: 0.9 });
  }

  /** The extra neon shape that tells an evolved tower apart. Drawn around (0, 0), animated by rotation. */
  private drawOrnament(evolution: Evolution, view: TowerView, color: number): void {
    const s = this.layout.scale;
    const g = view.ornament.clear();
    const r = 0.21 * s;
    const stroke = { width: Math.max(1.2, 0.02 * s), color, alpha: 0.95 };
    switch (evolution) {
      case 'sniper':
        g.circle(0, 0, r).stroke({ ...stroke, alpha: 0.5 });
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2;
          g.moveTo(Math.cos(a) * r * 0.75, Math.sin(a) * r * 0.75).lineTo(Math.cos(a) * r * 1.25, Math.sin(a) * r * 1.25);
        }
        g.stroke(stroke);
        break;
      case 'gatling':
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          g.circle(Math.cos(a) * r, Math.sin(a) * r, r * 0.13);
        }
        g.stroke(stroke);
        break;
      case 'inferno':
        g.poly([0, -r * 1.15, r * 1.15, 0, 0, r * 1.15, -r * 1.15, 0]).stroke(stroke);
        break;
      case 'quake':
        g.rect(-r * 1.05, -r * 1.05, r * 2.1, r * 2.1).stroke({ ...stroke, alpha: 0.7 });
        g.rect(-r * 0.45, -r * 0.45, r * 0.9, r * 0.9).stroke(stroke);
        break;
      case 'prism':
        g.poly([0, r * 1.05, r * 0.91, -r * 0.52, -r * 0.91, -r * 0.52]).stroke(stroke);
        break;
      case 'railgun':
        g.moveTo(-r * 0.25, -r * 0.5).lineTo(-r * 0.25, -r * 1.5).moveTo(r * 0.25, -r * 0.5).lineTo(r * 0.25, -r * 1.5).stroke(stroke);
        break;
    }
  }

  private destroyTowerView(view: TowerView): void {
    view.root.destroy({ children: true });
    view.wave?.destroy();
    view.charge?.destroy();
    view.ring?.destroy();
    view.pips.destroy();
    view.ornament.destroy();
  }

  private updateTowers(simDt: number, realDt: number, selected: Tower | null): void {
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
    const overclocked = game.overclocked;
    for (const tower of game.towers) {
      let view = this.towerViews.get(tower);
      if (!view) {
        view = this.createTowerView(tower);
        this.towerViews.set(tower, view);
      }
      const pair = neonPair(damageTypeColor(tower.damageType));
      const signature = `${tower.level}|${tower.evolution ?? ''}`;
      if (view.signature !== signature) {
        view.signature = signature;
        this.drawPips(tower, view);
        view.glow.texture = tex(`${this.towerSprite(tower)}-glow`);
        view.center.texture = tex(this.towerSprite(tower));
        if (tower.evolution) this.drawOrnament(tower.evolution, view, toHex(pair.core));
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
      const jammed = game.time < tower.jammedUntil;
      view.root.alpha = jammed ? 0.35 + 0.25 * Math.sin(this.clock * 30) : 1;
      view.glow.alpha = overclocked ? 1 : idle;
      view.center.tint = overclocked && Math.sin(this.clock * 24) > 0 ? 0xffffff : toHex(pair.core);
      view.ornament.alpha = jammed ? 0.2 : 0.9;

      if (tower.type === 'triangle' || tower.evolution === 'sniper') {
        // Turn smoothly towards the target; the sprite points up at rest.
        let delta = ((tower.aim - view.heading + 540) % 360) - 180;
        if (Math.abs(delta) < 0.5 || !game.playing) delta = tower.aim - view.heading;
        view.heading += delta * Math.min(1, realDt * 14);
        const rotation = (-(view.heading - 90) * Math.PI) / 180;
        if (tower.type === 'triangle') view.root.rotation = rotation;
        view.ornament.rotation = rotation;
      } else if (tower.evolution === 'gatling') {
        view.ornament.rotation += realDt * (since < 0.5 ? 9 : 1.5);
      } else if (tower.evolution === 'inferno') {
        view.ornament.rotation += realDt * (tower.attacking ? 2.5 : 0.4);
        view.ornament.scale.set(1 + (tower.attacking ? 0.08 * Math.sin(this.clock * 12) : 0));
      } else if (tower.evolution === 'quake') {
        const pulse = Math.max(0, 1 - (game.time - (tower.nextPulse - 1.6)) / 0.3);
        view.ornament.scale.set(1 + 0.35 * pulse);
      }

      if (view.wave) {
        if (tower.attacking && !jammed) {
          view.wavePhase = (view.wavePhase + simDt) % 1;
          view.spin += simDt * (Math.PI / 2 / 0.75);
          const p = view.wavePhase;
          const grow = p < 2 / 3 ? 0.1 + 0.5 * Math.sin(((p * 3) / 2) * (Math.PI / 2)) : 0.6;
          const alpha = p < 0.683 ? (0.6 * p) / 0.683 : p < 0.867 ? 0.6 : (0.6 * (1 - p)) / 0.133;
          view.wave.position.set(x, y);
          view.wave.scale.set((grow * game.towerCellRange(tower) * TOWER_SCALE * s) / PPU);
          view.wave.alpha = alpha;
          view.wave.tint = tower.evolution === 'inferno' ? 0xff8a3c : toHex(pair.glow);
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
          view.charge.tint = ratio >= 0.999 && Math.sin(this.clock * 10) > 0 ? GOLD : 0xffffff;
        }
        const ring = game.chargingRing(tower);
        view.ring.visible = ring > 0;
        if (view.ring.visible) {
          view.ring.position.set(x, y);
          view.ring.scale.set((ring * TOWER_SCALE * s) / PPU);
        }
      }
      if (tower === selected) view.glow.alpha = 1;
    }
  }

  // --------------------------------------------------------------- enemies

  private updateEnemies(): void {
    const game = this.game;
    const s = this.layout.scale;
    const live = new Set(game.enemies);
    for (const [enemy, view] of this.enemyViews) {
      if (!live.has(enemy)) {
        view.root.destroy({ children: true });
        view.bar.destroy();
        view.barBack.destroy();
        this.enemyViews.delete(enemy);
      }
    }
    for (const enemy of game.enemies) {
      let view = this.enemyViews.get(enemy);
      if (!view) {
        const root = new Container();
        const glow = sprite(`enemy-${enemy.type}-glow`, true);
        let center: Sprite;
        if (enemy.final && this.bossTexture) {
          center = new Sprite(this.bossTexture);
          center.anchor.set(0.5);
          // The emblem is 512 px for a 100 px slot: bring it back to sprite scale.
          center.scale.set(1.7 * (100 / this.bossTexture.width));
          glow.scale.set(1.6);
        } else {
          center = sprite(`enemy-${enemy.type}-center${enemy.boss || enemy.mega || enemy.final ? '-boss' : ''}`);
        }
        root.addChild(glow, center);
        let shield: Sprite | null = null;
        if (enemy.type === 'circle') {
          shield = sprite('enemy-circle-shield');
          shield.tint = SHIELD_TINT;
          root.addChild(shield);
        }
        const barBack = new Sprite(Texture.WHITE);
        barBack.anchor.set(0, 0.5);
        barBack.tint = 0x000000;
        barBack.alpha = 0.6;
        const bar = new Sprite(tex('health-bar'));
        bar.anchor.set(0, 0.5);
        this.enemiesLayer.addChild(root);
        this.barsLayer.addChild(barBack, bar);
        view = { root, glow, center, shield, bar, barBack };
        this.enemyViews.set(enemy, view);
      }
      const x = this.sx(enemy.x);
      const y = this.sy(enemy.y);
      const k = (enemy.scale * s) / PPU;
      const hover = enemy.flying ? 1 + 0.06 * Math.sin(this.clock * 9 + enemy.id) : 1;
      view.root.position.set(x, y);
      view.root.scale.set(k * hover * easeOutBack((game.time - enemy.born) / 0.3));
      let angle = enemy.angle;
      if (enemy.spin >= 0) angle += 360 * Math.sin((enemy.spin * Math.PI) / 2);
      if (enemy.final) angle = this.clock * 25;
      if (enemy.mega) angle += this.clock * 12;
      const rotation = (-angle * Math.PI) / 180;
      view.glow.rotation = view.center.rotation = rotation;

      const frozen = game.time < enemy.frozenUntil;
      const colors = frozen ? { core: rgb(0.9, 1, 1), glow: ICE } : this.enemyColors(enemy);
      view.glow.tint = toHex(colors.glow);
      const invulnerable = game.time < enemy.invulnerableUntil;
      if (enemy.final && this.bossTexture) {
        view.center.tint = invulnerable ? (Math.sin(this.clock * 40) > 0 ? 0xffffff : 0xff8080) : frozen ? 0xb8f4ff : 0xffffff;
      } else {
        view.center.tint = toHex(colors.core);
      }
      view.root.alpha = invulnerable && !enemy.final ? 0.6 : 1;

      if (view.shield) {
        const ratio = Math.min(1, Math.max(0, enemy.shield / enemy.shieldMax));
        view.shield.visible = ratio > 0;
        view.shield.scale.set(ratio);
      }
      view.bar.visible = view.barBack.visible = enemy.healthBarShown && !enemy.final;
      if (view.bar.visible) {
        const lift = Math.max(0.15, enemy.scale * 0.5 + 0.02);
        const bx = this.sx(enemy.x - 0.35 * enemy.scale - 0.045);
        const by = this.sy(enemy.y + lift);
        const full = 0.7 * k * 100;
        view.barBack.position.set(bx - 1, by);
        view.barBack.width = full + 2;
        view.barBack.height = Math.max(3, 8 * k + 2);
        view.bar.position.set(bx, by);
        view.bar.scale.set(Math.max(0, enemy.hp / enemy.maxHp) * 0.7 * k, k);
        view.bar.tint = enemy.guarded ? 0xffa0a0 : game.time < enemy.markedUntil ? 0xffe066 : 0xffffff;
      }
      if (enemy.flying && game.playing && Math.random() < 0.5) {
        this.effects.burst(enemy.x, enemy.y, ENEMY_COLOR, 1, { speed: 0.05, life: 0.35, size: 0.06 });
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

  /** Warden domes, guarded marks, the aegis around the base, the lance reticle. */
  private drawAuras(ghost: Ghost | null): void {
    const g = this.auraGraphics.clear();
    const game = this.game;
    const s = this.layout.scale;
    const pulse = 0.5 + 0.5 * Math.sin(this.clock * 4);
    for (const enemy of game.enemies) {
      if (enemy.type === 'pentagon') {
        const r = WARDEN.radius * (enemy.boss ? 1.3 : 1) * s;
        g.circle(this.sx(enemy.x), this.sy(enemy.y), r)
          .fill({ color: 0xff2020, alpha: 0.05 + 0.03 * pulse })
          .stroke({ width: Math.max(1, 0.02 * s), color: 0xff5050, alpha: 0.35 + 0.25 * pulse });
      }
      if (game.time < enemy.invulnerableUntil) {
        g.circle(this.sx(enemy.x), this.sy(enemy.y), enemy.scale * 0.75 * s).stroke({
          width: Math.max(2, 0.04 * s),
          color: 0xffffff,
          alpha: 0.5 + 0.5 * Math.sin(this.clock * 30),
        });
      }
      if (game.time < enemy.frozenUntil) {
        g.star(this.sx(enemy.x), this.sy(enemy.y), 6, enemy.scale * 0.62 * s, enemy.scale * 0.4 * s).stroke({
          width: Math.max(1, 0.015 * s),
          color: toHex(ICE),
          alpha: 0.8,
        });
      }
    }
    if (game.time < game.aegisUntil) {
      const gx = this.sx(game.grid.centerX(game.grid.goal));
      const gy = this.sy(game.grid.centerY(game.grid.goal));
      const r = (0.34 + 0.02 * pulse) * s;
      const points: number[] = [];
      for (let i = 0; i < 6; i++) {
        const a = this.clock * 0.8 + (i * Math.PI) / 3;
        points.push(gx + r * Math.cos(a), gy + r * Math.sin(a));
      }
      g.poly(points).fill({ color: toHex(AMBER), alpha: 0.12 }).stroke({ width: Math.max(2, 0.035 * s), color: toHex(AMBER), alpha: 0.9 });
    }
    for (const strike of game.strikes) {
      const left = Math.max(0, strike.at - game.time) / ABILITIES.lance.duration;
      g.circle(this.sx(strike.x), this.sy(strike.y), LANCE.radius * s * (0.3 + 0.7 * left)).stroke({
        width: Math.max(2, 0.03 * s),
        color: 0xffffff,
        alpha: 1 - left * 0.5,
      });
    }
    if (ghost && ghost.kind === 'lance') {
      const x = this.sx(ghost.x);
      const y = this.sy(ghost.y);
      const r = LANCE.radius * s;
      g.circle(x, y, r)
        .fill({ color: 0xd126ff, alpha: 0.1 })
        .stroke({ width: Math.max(1.5, 0.025 * s), color: 0xffffff, alpha: 0.6 + 0.4 * pulse });
      g.moveTo(x - r * 1.2, y).lineTo(x - r * 0.6, y).moveTo(x + r * 0.6, y).lineTo(x + r * 1.2, y);
      g.moveTo(x, y - r * 1.2).lineTo(x, y - r * 0.6).moveTo(x, y + r * 0.6).lineTo(x, y + r * 1.2);
      g.stroke({ width: Math.max(1.5, 0.025 * s), color: 0xffffff, alpha: 0.9 });
    }
  }

  // ----------------------------------------------------------------- shots

  private updateShots(simDt: number, realDt: number): void {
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
      if (simDt > 0) this.effects.burst(bullet.x, bullet.y, bullet.color, 1, { speed: 0.08, life: 0.22, size: 0.05 * bullet.scale });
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

    // Lance beams: a column of light from the top of the screen that thins out.
    for (let i = this.beamPool.length - 1; i >= 0; i--) {
      const beam = this.beamPool[i];
      beam.life -= realDt;
      if (beam.life <= 0) {
        beam.glow.destroy();
        beam.core.destroy();
        this.beamPool.splice(i, 1);
        continue;
      }
      const k = beam.life / 0.45;
      const length = this.layout.height * 1.2;
      beam.glow.scale.set(length, (0.9 * s * k) / 16);
      beam.core.scale.set(length, (0.5 * s * k) / 16);
      beam.glow.alpha = beam.core.alpha = Math.min(1, k * 2);
    }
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

    if (ghost && ghost.kind === 'tower' && ghost.cell) {
      const x = game.grid.centerX(ghost.cell);
      const y = game.grid.centerY(ghost.cell);
      const pair = neonPair(damageTypeColor(game.damageType));
      const boost = ghost.cell.tile === 'rangeBooster' ? 1 : 0;
      const range = (TOWER_LEVELS[ghost.type][0].cellRange + boost) * game.perks.range[ghost.type] * game.rules.towerRange;
      showRange(ghost.type, x, y, range, pair.core);
      this.ghostSprite.texture = tex(`tower-${ghost.type}_1`);
      this.ghostSprite.visible = true;
      this.ghostSprite.position.set(this.sx(x), this.sy(y));
      this.ghostSprite.scale.set(s / TOWER_PPU);
      this.ghostSprite.tint = ghost.valid ? toHex(pair.core) : 0xff4040;
      this.ghostSprite.alpha = ghost.valid ? 0.6 : 0.45;
    } else if (ghost && ghost.kind === 'booster' && ghost.cell) {
      this.ghostTile.visible = true;
      this.ghostTile.position.set(this.sx(game.grid.centerX(ghost.cell)), this.sy(game.grid.centerY(ghost.cell)));
      this.ghostTile.scale.set((0.1954 * s) / PPU);
      this.ghostTile.tint = toHex(tileTypeColor(ghost.booster === 'damage' ? 'damageBooster' : 'rangeBooster'));
      this.ghostTile.alpha = ghost.valid ? 1 : 0.35;
    } else if (selected) {
      const pair = neonPair(damageTypeColor(selected.damageType));
      showRange(selected.type, selected.x, selected.y, game.towerCellRange(selected), pair.glow);
    }
  }

  /** Dots flowing from each spawner to the base along the enemies' routes. */
  private drawPaths(paths: Cell[][] | null, previewing: boolean): void {
    const g = this.pathGraphics.clear();
    // While a tower is dragged over a cell that would block everything, show no route at all.
    if (!paths) return;
    const grid = this.game.grid;
    const s = this.layout.scale;
    const spacing = 0.2;
    const radius = Math.max(1.2, 0.022 * s);
    for (const path of paths) {
      if (path.length < 2) continue;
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
      g.moveTo(this.sx(mx - dx), this.sy(my - dy))
        .lineTo(this.sx(mx), this.sy(my))
        .stroke({ width: Math.max(2, 0.05 * s), color: toHex(damageTypeColor(a.damageType)), alpha: 0.9, cap: 'round' });
      g.moveTo(this.sx(mx), this.sy(my))
        .lineTo(this.sx(mx + dx), this.sy(my + dy))
        .stroke({ width: Math.max(2, 0.05 * s), color: toHex(damageTypeColor(b.damageType)), alpha: 0.9, cap: 'round' });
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

  /** Banner, damage frame, flashes, fireworks and the breathing of the base. */
  private updateAmbience(dt: number): void {
    const { layout, game } = this;
    const banner = this.banner;
    if (banner.life > 0) {
      banner.life -= dt;
      const k = 1 - banner.life / banner.total;
      const visible = banner.life > 0;
      const alpha = k < 0.12 ? k / 0.12 : k > 0.7 ? Math.max(0, (1 - k) / 0.3) : 1;
      this.bannerText.visible = visible;
      this.bannerSub.visible = visible && this.bannerSub.text.length > 0;
      this.bannerText.alpha = this.bannerSub.alpha = alpha;
      this.bannerText.scale.set(0.9 + 0.2 * k);
      this.bannerText.x = layout.width / 2 + (k < 0.12 ? (Math.random() - 0.5) * 14 : 0);
    }

    this.flash = Math.max(0, this.flash - dt * 1.8);
    const danger = game.lives <= 3 && game.playing ? 0.25 + 0.2 * Math.sin(this.clock * 6) : 0;
    const frame = Math.max(this.flash, danger);
    const g = this.frameFlash.clear();
    if (frame > 0.01) {
      for (let i = 0; i < 6; i++) {
        const inset = i * Math.max(4, layout.width * 0.008);
        g.rect(inset, inset, layout.width - 2 * inset, layout.height - 2 * inset).stroke({
          width: Math.max(4, layout.width * 0.008),
          color: 0xff1a1a,
          alpha: frame * 0.5 * (1 - i / 6),
        });
      }
    }
    this.white = Math.max(0, this.white - dt * 2.2);
    this.whiteFlash.alpha = this.effectsOn ? this.white * 0.6 : 0;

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
    for (const spawner of this.spawners) {
      spawner.scale.set(k * (game.spawner.waiting ? 1 : 1 + 0.1 * Math.sin(this.clock * 9)));
    }
  }
}
