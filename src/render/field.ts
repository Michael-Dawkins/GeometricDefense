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
import { type Layout, worldToScreenX, worldToScreenY } from './layout';

export type Ghost =
  | { kind: 'tower'; type: TowerType; cell: Cell | null; valid: boolean }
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
  private readonly tilesLayer = new Container();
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
  private menuLevel = 0;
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
      this.tilesLayer,
      this.underLayer,
      this.border,
      this.marksLayer,
      this.towersLayer,
      this.enemiesLayer,
      this.shotsLayer,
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

    this.overlay.addChild(this.dim, this.menu);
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
    this.buildTiles();
    this.drawBorder();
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

  /** Forget tile animations (new map). */
  resetTiles(): void {
    this.tileStates = [];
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
    this.updateTowers(simDt);
    this.updateEnemies();
    this.updateShots();
    this.updateRangeAndGhost(selected, ghost);
    this.updateMenu(selected);
    this.dim.alpha = dim;
    this.dim.visible = dim > 0.01;
    this.world.x = this.shakeOffset() * this.layout.scale;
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
    return { root, glow, center, wave, wavePhase: 0, spin: 0, charge, ring, level: tower.level };
  }

  private destroyTowerView(view: TowerView): void {
    view.root.destroy({ children: true });
    view.wave?.destroy();
    view.charge?.destroy();
    view.ring?.destroy();
  }

  private updateTowers(simDt: number): void {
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
        view.glow.texture = tex(`tower-${tower.type}_${tower.level}-glow`);
        view.center.texture = tex(`tower-${tower.type}_${tower.level}`);
      }
      const x = this.sx(tower.x);
      const y = this.sy(tower.y);
      let k = (TOWER_SCALE * s) / TOWER_PPU;
      const since = game.time - tower.lastShot;
      if (tower.type !== 'square' && since >= 0 && since < 1 / 6) k *= 1 - 0.2 * Math.sin(Math.PI * since * 6);
      view.root.scale.set(k);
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
        const center = sprite(`enemy-${enemy.type}-center${enemy.boss ? '-boss' : ''}`);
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
      view.root.scale.set(k);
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
        view.bar.position.set(this.sx(enemy.x - 0.15), this.sy(enemy.y + 0.15));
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

  private updateShots(): void {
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
    if (selected !== this.menuFor || (selected && selected.level !== this.menuLevel)) {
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
    this.menuLevel = tower ? tower.level : 0;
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

    backdrop(cx - 0.55 * m, cy - 0.63 * m, 1.1 * m, 0.3 * m);
    this.dpsLabel = new Text({ text: '', style: { ...font, fontSize: 0.18 * m } });
    this.dpsLabel.anchor.set(0.5);
    this.dpsLabel.position.set(cx, cy - 0.48 * m);
    this.menu.addChild(this.dpsLabel);
  }
}
