import { Container, Graphics, Sprite, Text } from 'pixi.js';
import type { Progress } from '../meta/progress';
import { damageTypeColor, neonPair, toHex, withSaturation } from '../sim/color';
import type { Game } from '../sim/game';
import type { BoosterKind, DamageType, TowerType } from '../sim/types';
import { SPAWN, TOWER_COST } from '../sim/values';
import { tex } from './assets';
import { type Rect, inRect } from './field';
import { HUD_ROW, type Layout } from './layout';

export type HudTarget =
  | 'tiles'
  | 'damage'
  | 'time'
  | 'wave'
  | 'pause'
  | 'menu:settings'
  | 'menu:maps'
  | 'menu:upgrades'
  | 'menu:guide'
  | `tower:${TowerType}`
  | `booster:${BoosterKind}`;

export interface HudState {
  tileMode: boolean;
  /** The pause menu (MAPS / UPGRADES / GUIDE / SETTINGS) is showing. */
  menu: boolean;
  /** Tower type picked for tap-to-build, if any. */
  armed: TowerType | null;
}

const DAMAGE_LABELS: Record<DamageType, { title: string; hint: string; icon: string }> = {
  plasma: { title: 'PLASMA', hint: 'Boost nearby towers', icon: 'plasma-icon' },
  antimatter: { title: 'ANTIMATTER', hint: 'Slow enemies down', icon: 'snail-icon' },
  ion: { title: 'ION CHARGE', hint: 'Press your towers', icon: 'ion-charge-icon' },
};

const TOWER_TYPES: TowerType[] = ['circle', 'square', 'triangle'];
const MENU_ITEMS = ['maps', 'upgrades', 'guide', 'settings'] as const;

interface TowerButton {
  type: TowerType;
  root: Container;
  glow: Sprite;
  center: Sprite;
  cost: Text;
  rect: Rect;
}

interface BoosterButton {
  kind: BoosterKind;
  icon: Sprite;
  count: Text;
  tint: number;
  rect: Rect;
}

function icon(name: string, x: number, y: number, size: number): Sprite {
  const s = new Sprite(tex(name));
  s.anchor.set(0.5);
  s.position.set(x, y);
  s.width = s.height = size;
  return s;
}

/** The bottom bar, the play / pause button and the pause menu. */
export class HudView {
  readonly root = new Container();

  private layout!: Layout;
  private hits: { target: HudTarget; rect: Rect; active: () => boolean }[] = [];
  private bar = new Graphics();
  private selectorBack = new Graphics();
  private tinted: (Sprite | Text)[] = [];
  private towerButtons: TowerButton[] = [];
  private boosterButtons: BoosterButton[] = [];
  private tilesIcon!: Sprite;
  private damageIcon!: Sprite;
  private damageTitle!: Text;
  private damageHint!: Text;
  private timeText!: Text;
  private waveText!: Text;
  private startWave!: Text;
  private livesText!: Text;
  private moneyText!: Text;
  private pauseButton!: Sprite;
  private pauseAmount = 1;
  private menu = new Container();
  private menuBack = new Graphics();
  private menuBottom = 0;
  private deltas: { text: Text; age: number }[] = [];
  private clock = 0;
  private state: HudState = { tileMode: false, menu: true, armed: null };
  private armedRing = new Graphics();
  private countdownBar = new Graphics();
  private waveBarRect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private title!: Text;

  constructor(
    private readonly game: Game,
    private readonly progress: Progress,
  ) {}

  setLayout(layout: Layout): void {
    this.layout = layout;
    this.root.removeChildren().forEach((child) => child.destroy({ children: true }));
    this.hits = [];
    this.tinted = [];
    this.towerButtons = [];
    this.boosterButtons = [];
    this.deltas = [];
    this.bar = new Graphics();
    this.selectorBack = new Graphics();
    this.menu = new Container();
    this.menuBack = new Graphics();
    this.armedRing = new Graphics();
    this.countdownBar = new Graphics();
    this.root.addChild(this.bar, this.selectorBack, this.armedRing, this.countdownBar);

    const { u, width, height, compact } = layout;
    const font = (size: number) => ({ fontFamily: 'Exo', fontSize: Math.max(9, size * u), fill: 0xffffff });
    // Design coordinates: x from the left, v from the bottom of the bar.
    // In the wide layout the three groups stick to the left, centre and right.
    const left = (x: number) => x * u;
    const centre = (x: number) => (compact ? x * u : width / 2 + (x - 960) * u);
    const right = (x: number) => (compact ? x * u : width - (1920 - x) * u);
    const row = (r: number, v: number) => height - (r * HUD_ROW + v) * u;
    const top = compact ? 1 : 0;
    const add = <T extends Sprite | Text>(item: T, tinted = true): T => {
      this.root.addChild(item);
      if (tinted) this.tinted.push(item);
      return item;
    };
    const text = (value: string, size: number, x: number, y: number, anchorX = 0): Text => {
      const t = new Text({ text: value, style: font(size) });
      t.anchor.set(anchorX, 0.5);
      t.position.set(x, y);
      return add(t);
    };
    const hit = (target: HudTarget, rect: Rect, active: () => boolean = () => true) => {
      this.hits.push({ target, rect, active });
    };
    const around = (x: number, y: number, w: number, h: number): Rect => ({ x: x - w / 2, y: y - h / 2, w, h });

    // --- build tiles toggle, tower buttons and booster buttons
    const tilesX = left(compact ? 70 : 100);
    this.tilesIcon = add(icon('place-tile-icon', tilesX, row(top, 60), 74 * u));
    hit('tiles', around(tilesX, row(top, 82), 130 * u, HUD_ROW * u));

    const towerXs = compact ? [200, 330, 460] : [192, 384, 576];
    TOWER_TYPES.forEach((type, i) => {
      const x = left(towerXs[i]);
      const y = row(top, 104);
      const root = new Container();
      root.position.set(x, y);
      const glow = new Sprite(tex(`tower-${type}_1-glow`));
      const center = new Sprite(tex(`tower-${type}_1`));
      glow.anchor.set(0.5);
      center.anchor.set(0.5);
      glow.blendMode = 'add';
      glow.width = glow.height = center.width = center.height = 104 * u;
      root.addChild(glow, center);
      this.root.addChild(root);
      const cost = new Text({ text: String(TOWER_COST[type]), style: font(34) });
      cost.anchor.set(0.5);
      cost.position.set(x, row(top, 30));
      this.root.addChild(cost);
      const rect = around(x, row(top, 82), (compact ? 128 : 180) * u, HUD_ROW * u);
      this.towerButtons.push({ type, root, glow, center, cost, rect });
      hit(`tower:${type}`, rect, () => !this.state.tileMode && this.progress.towerUnlocked(type));
    });

    const boosterXs = compact ? [230, 400] : [266, 442];
    (['range', 'damage'] as BoosterKind[]).forEach((kind, i) => {
      const x = left(boosterXs[i]);
      const y = row(top, 82);
      const sprite = icon(`${kind}-booster-icon`, x, y, 84 * u);
      this.root.addChild(sprite);
      const count = new Text({ text: '0', style: font(40) });
      count.anchor.set(0, 0.5);
      count.position.set(x + 56 * u, y);
      this.root.addChild(count);
      const rect = around(x + 20 * u, y, 170 * u, HUD_ROW * u);
      this.boosterButtons.push({ kind, icon: sprite, count, tint: kind === 'range' ? 0xf8ff78 : 0x96eeff, rect });
      hit(`booster:${kind}`, rect, () => this.state.tileMode);
    });

    // --- damage type selector
    const sel = compact
      ? { x0: 545, x1: 990, icon: 600, label: 800, title: 38, hint: 29 }
      : { x0: 663, x1: 1127, icon: 728, label: 940, title: 39, hint: 34 };
    const selRect: Rect = {
      x: centre(sel.x0),
      y: row(top, compact ? 150 : 123),
      w: (sel.x1 - sel.x0) * u,
      h: (compact ? 135 : 123) * u,
    };
    this.selectorRect = selRect;
    this.damageIcon = add(icon('snail-icon', centre(sel.icon), row(top, compact ? 82 : 62), 90 * u));
    this.damageTitle = text('', sel.title, centre(sel.label), row(top, compact ? 108 : 88), 0.5);
    this.damageHint = text('', sel.hint, centre(sel.label), row(top, compact ? 56 : 36), 0.5);
    hit('damage', selRect);

    // --- time, wave, lives, money
    const p = compact
      ? { time: 60, wave: 400, heart: 620, dollar: 800, v: 82 }
      : { time: 1172, wave: 1365, heart: 1523, dollar: 1744, v: 42 };
    const statSize = compact ? 44 : 36;
    const iconSize = (compact ? 60 : 50) * u;
    const gap = (compact ? 44 : 36) * u;
    add(icon('time', right(p.time), row(0, p.v), iconSize));
    this.timeText = text('1X', statSize, right(p.time) + gap, row(0, p.v));
    hit('time', { x: right(p.time) - 50 * u, y: row(0, HUD_ROW), w: 190 * u, h: HUD_ROW * u });

    const waveX = compact ? left(p.wave) : centre(p.wave);
    this.waveText = text('', statSize, waveX, row(0, p.v), 0.5);
    this.startWave = text('START WAVE!', compact ? 34 : 32, waveX, row(0, p.v + (compact ? 58 : 52)), 0.5);
    const barWidth = (compact ? 240 : 210) * u;
    this.waveBarRect = { x: waveX - barWidth / 2, y: row(0, p.v + (compact ? 30 : 26)), w: barWidth, h: Math.max(2, 4 * u) };
    hit('wave', around(waveX, row(0, HUD_ROW / 2), 280 * u, HUD_ROW * u));

    add(icon('heart', right(p.heart), row(0, p.v), iconSize));
    this.livesText = text('', statSize, right(p.heart) + gap, row(0, p.v));
    add(icon('dollar', right(p.dollar), row(0, p.v), iconSize));
    this.moneyText = text('', statSize, right(p.dollar) + gap, row(0, p.v));

    // --- pause menu and play / pause button
    const mu = compact ? Math.min(u * 1.5, height / 1250) : Math.max(u, Math.min(0.75, height / 900));
    const panelW = 560 * mu;
    const panelH = 610 * mu;
    const panelX = (width - panelW) / 2;
    this.menuBottom = panelH;
    this.menu.addChild(this.menuBack);
    this.menuBack.rect(panelX, 0, panelW, panelH).fill({ color: 0xffffff, alpha: 1 });
    this.title = new Text({
      text: 'GEOMETRIC DEFENSE',
      style: { fontFamily: 'Exo', fontSize: 46 * mu, fill: 0xffffff, letterSpacing: 5 * mu },
    });
    this.title.anchor.set(0.5);
    this.title.position.set(width / 2, 70 * mu);
    this.menu.addChild(this.title);
    this.menu.addChild(
      new Graphics()
        .moveTo(width / 2 - 200 * mu, 118 * mu)
        .lineTo(width / 2 + 200 * mu, 118 * mu)
        .stroke({ width: Math.max(1, 3 * mu), color: 0xffffff, alpha: 0.5 }),
    );
    MENU_ITEMS.forEach((item, i) => {
      const label = new Text({
        text: item.toUpperCase(),
        style: { fontFamily: 'Exo', fontSize: 58 * mu, fill: 0xffffff },
      });
      label.anchor.set(0.5);
      const y = (195 + i * 108) * mu;
      label.position.set(width / 2, y);
      this.menu.addChild(label);
      this.tinted.push(label);
      hit(`menu:${item}`, around(width / 2, y, panelW, 104 * mu), () => this.state.menu);
    });
    this.root.addChild(this.menu);

    this.pauseButton = add(icon('play-btn', 0, 0, layout.pauseSize));
    this.placePauseButton();
  }

  private selectorRect: Rect = { x: 0, y: 0, w: 0, h: 0 };

  private pauseRect(): Rect {
    const b = this.pauseButton;
    const size = Math.max(44, b.width);
    return { x: b.x - size / 2, y: b.y - size / 2, w: size, h: size };
  }

  private placePauseButton(): void {
    const { width, hudTop, pauseSize } = this.layout;
    const pad = Math.max(6, pauseSize * 0.25);
    const k = this.pauseAmount * this.pauseAmount * (3 - 2 * this.pauseAmount);
    const restX = width - pad - pauseSize / 2;
    const restY = pad + pauseSize / 2;
    const menuY = Math.min(hudTop - pauseSize - 4, Math.max(hudTop / 2, this.menuBottom + pauseSize + 8));
    this.pauseButton.position.set(restX + (width / 2 - restX) * k, restY + (menuY - restY) * k);
    this.pauseButton.width = this.pauseButton.height = pauseSize * (1 + k);
  }

  /** What is under the pointer, if anything. */
  hit(x: number, y: number): HudTarget | null {
    if (inRect(this.pauseRect(), x, y)) return 'pause';
    for (const h of this.hits) {
      if (h.active() && inRect(h.rect, x, y)) return h.target;
    }
    return null;
  }

  /** True when the point belongs to the bottom bar. */
  overBar(y: number): boolean {
    return y >= this.layout.hudTop;
  }

  moneySpent(amount: number): void {
    const t = new Text({
      text: `-${amount}`,
      style: { fontFamily: 'Exo', fontSize: Math.max(9, 30 * this.layout.u), fill: 0xffffff },
    });
    t.anchor.set(0, 0.5);
    t.position.set(this.moneyText.x + 40 * this.layout.u, this.moneyText.y - 40 * this.layout.u);
    this.root.addChild(t);
    this.deltas.push({ text: t, age: 0 });
  }

  update(realDt: number, state: HudState): void {
    this.state = state;
    this.clock += realDt;
    const { game, progress, layout } = this;
    const color = damageTypeColor(game.damageType);
    const light = toHex(withSaturation(color, 0.2));
    const pair = neonPair(color);

    this.bar
      .clear()
      .rect(0, layout.hudTop, layout.width, layout.hudHeight)
      .fill({ color: 0x000000 })
      .rect(0, layout.hudTop, layout.width, layout.hudHeight)
      .fill({ color: toHex(pair.glow), alpha: 0.125 });
    const r = this.selectorRect;
    this.selectorBack.clear().rect(r.x, r.y, r.w, r.h).fill({ color: toHex(pair.glow), alpha: 0.14 });
    this.menuBack.tint = toHex(pair.glow);
    this.menuBack.alpha = 0.125;
    for (const item of this.tinted) item.tint = light;

    this.tilesIcon.alpha = state.tileMode ? 1 : 0.85;
    for (const b of this.towerButtons) {
      const visible = !state.tileMode && progress.towerUnlocked(b.type);
      b.root.visible = b.cost.visible = visible;
      if (!visible) continue;
      const affordable = game.canAfford(b.type);
      b.glow.tint = toHex(pair.glow);
      b.center.tint = toHex(pair.core);
      b.root.alpha = affordable ? 1 : 0.5;
      b.cost.tint = affordable ? 0xffffff : 0x808080;
    }
    for (const b of this.boosterButtons) {
      b.icon.visible = b.count.visible = state.tileMode;
      if (!state.tileMode) continue;
      const amount = game.boosters[b.kind];
      const value = String(amount);
      if (b.count.text !== value) b.count.text = value;
      b.icon.tint = amount > 0 ? b.tint : 0x808080;
      b.count.tint = amount > 0 ? light : 0x808080;
    }

    const labels = DAMAGE_LABELS[game.damageType];
    this.damageIcon.texture = tex(labels.icon);
    setText(this.damageTitle, labels.title);
    setText(this.damageHint, labels.hint);
    setText(this.timeText, `${game.timeScale}X`);
    setText(this.waveText, `${game.spawner.wave} / ${SPAWN.waves}`);
    setText(this.livesText, String(game.lives));
    setText(this.moneyText, String(game.money));
    this.startWave.visible = game.canStartWave;
    this.startWave.alpha = 0.45 + 0.55 * Math.abs(Math.cos(this.clock * 2.2));
    const bonus = game.earlyBonus;
    const bossNext = SPAWN.megaWaves.includes(game.spawner.wave + 1);
    setText(this.startWave, bonus > 0 ? `${bossNext ? 'BOSS' : 'NEXT'} WAVE  +${bonus}` : bossNext ? 'BOSS WAVE!' : 'START WAVE!');
    if (game.canStartWave && bossNext) this.startWave.tint = 0xff6a6a;
    const countdown = game.spawner.countdown;
    this.countdownBar.clear();
    if (game.canStartWave && countdown !== null) {
      const wb = this.waveBarRect;
      this.countdownBar
        .rect(wb.x, wb.y, wb.w, wb.h)
        .fill({ color: 0xffffff, alpha: 0.15 })
        .rect(wb.x, wb.y, wb.w * Math.max(0, countdown / SPAWN.countdown), wb.h)
        .fill({ color: light, alpha: 0.9 });
    } else if (!game.spawner.waiting && game.spawner.total > 0) {
      // While a wave is coming in, the bar shows how much of it is still to spawn.
      const wb = this.waveBarRect;
      this.countdownBar
        .rect(wb.x, wb.y, wb.w, wb.h)
        .fill({ color: 0xffffff, alpha: 0.12 })
        .rect(wb.x, wb.y, wb.w * (1 - game.spawner.progress / game.spawner.total), wb.h)
        .fill({ color: 0xff5a5a, alpha: 0.8 });
    }
    this.livesText.tint = game.lives <= 3 ? 0xff5a5a : light;
    this.title.tint = toHex(pair.core);

    this.armedRing.clear();
    const armed = state.armed && !state.tileMode ? this.towerButtons.find((b) => b.type === state.armed) : undefined;
    if (armed) {
      const r = armed.rect;
      const inset = 6 * layout.u;
      this.armedRing
        .roundRect(r.x + inset, r.y + inset, r.w - 2 * inset, r.h - 2 * inset, 14 * layout.u)
        .fill({ color: toHex(pair.glow), alpha: 0.16 + 0.06 * Math.sin(this.clock * 6) })
        .stroke({ width: Math.max(1, 3 * layout.u), color: toHex(pair.core), alpha: 0.9 });
    }

    this.menu.visible = state.menu;
    const target = game.playing ? 0 : 1;
    const step = realDt / 0.5;
    this.pauseAmount += Math.max(-step, Math.min(step, target - this.pauseAmount));
    this.pauseButton.texture = tex(game.playing ? 'pause-btn' : 'play-btn');
    this.placePauseButton();

    this.deltas = this.deltas.filter((d) => {
      d.age += realDt;
      if (d.age > 0.5) d.text.alpha = Math.max(0, 1 - (d.age - 0.5) / 0.2);
      if (d.age < 0.7) return true;
      d.text.destroy();
      return false;
    });
  }

  /** Screen rectangle of a tower button, to start the drag ghost from it. */
  towerButtonRect(type: TowerType): Rect | null {
    return this.towerButtons.find((b) => b.type === type)?.rect ?? null;
  }
}

function setText(target: Text, value: string): void {
  if (target.text !== value) target.text = value;
}
