import type { Application } from 'pixi.js';
import { Sound } from './audio';
import { MAPS, findMap } from './data/maps';
import type { Progress, UpgradeName } from './meta/progress';
import { FieldView, type Ghost, inRect } from './render/field';
import { type HudTarget, HudView } from './render/hud';
import { type Layout, computeLayout, screenToWorldX, screenToWorldY } from './render/layout';
import { Game } from './sim/game';
import { damageTypeColor, rgb } from './sim/color';
import { CELL, type BoosterKind, type Cell, type Tower, type TowerType } from './sim/types';
import { SPAWN } from './sim/values';
import { Panels } from './ui/panels';

const FUNNY_MESSAGES = [
  'Life can be tough',
  "You'll do better",
  'HAHA! Sorry...',
  'The answer is 42',
  "It's the doctor!",
  'Is it a bird? Is it a plane?',
  'Insert coin',
  'KNOCK OUT',
  'Instructions unclear, got stuck',
  'Come on, try one more time!',
];

type Drag =
  | { kind: 'tower'; type: TowerType; pointer: number }
  | { kind: 'booster'; booster: BoosterKind; pointer: number };

type Press =
  | { kind: 'hud'; target: HudTarget }
  | { kind: 'upgrade' }
  | { kind: 'sell' }
  | { kind: 'tower'; tower: Tower }
  | { kind: 'armed' }
  | { kind: 'empty' };

/** Wires the simulation, the views, the menus and the player's input together. */
export class App {
  readonly game = new Game();
  readonly sound = new Sound();
  readonly field: FieldView;
  readonly hud: HudView;
  readonly panels: Panels;

  selected: Tower | null = null;
  tileMode = false;
  /** Tower picked for tap-to-build: every tap on a free cell builds one. */
  armed: TowerType | null = null;

  private layout!: Layout;
  private ghost: Ghost | null = null;
  private drag: Drag | null = null;
  private press: Press | null = null;
  private dim = 1;
  private readonly carry = { value: 0 };
  /** Frame-time watch used to drop the glow pass on slow devices. */
  private perf = { time: 0, frames: 0, slow: 0, bloom: true };

  constructor(
    private readonly pixi: Application,
    readonly progress: Progress,
  ) {
    this.sound.enabled = progress.soundEnabled;
    this.sound.music.enabled = progress.musicEnabled;
    progress.onChange(() => {
      this.sound.enabled = progress.soundEnabled;
      this.sound.music.enabled = progress.musicEnabled;
    });

    const first = findMap(progress.lastMap);
    this.game.loadMap(first.data, () => progress.gameSetup(), first.difficulty);
    this.game.drainEvents();

    this.field = new FieldView(this.game);
    this.hud = new HudView(this.game, progress);
    pixi.stage.addChild(this.field.world, this.field.overlay, this.hud.root);

    this.panels = new Panels(document.body, progress, {
      blip: () => this.sound.play('ButtonClick'),
      loadMap: (id) => this.loadMap(id),
      replay: () => this.game.reloadMap(),
      resetProgress: () => this.resetProgress(),
      bought: (name) => this.bought(name),
    });

    this.relayout();
    pixi.renderer.on('resize', () => this.relayout());
    this.bindInput(pixi.canvas);
    pixi.ticker.add((ticker) => this.frame(ticker.deltaMS / 1000));
  }

  // ------------------------------------------------------------------ flow

  private relayout(): void {
    const { width, height } = this.pixi.screen;
    this.layout = computeLayout(width, height, this.game.grid.width, this.game.grid.height);
    this.field.setLayout(this.layout);
    this.hud.setLayout(this.layout);
  }

  loadMap(id: string): void {
    const map = findMap(id);
    this.progress.setLastMap(map.id);
    this.game.loadMap(map.data, undefined, map.difficulty);
  }

  private resetProgress(): void {
    this.progress.reset();
    this.game.damageType = 'antimatter';
    this.tileMode = false;
    this.armed = null;
    this.loadMap(this.progress.lastMap);
  }

  private bought(name: UpgradeName): void {
    if (name === 'IonCharge') this.panels.showTutorial('ion-charge');
    if (name === 'Plasma') this.panels.showTutorial('plasma');
  }

  private watchPerformance(dt: number): void {
    const perf = this.perf;
    if (!perf.bloom || document.hidden) return;
    perf.time += dt;
    perf.frames++;
    if (perf.time < 2) return;
    perf.slow = perf.frames / perf.time < 32 ? perf.slow + 1 : 0;
    perf.time = perf.frames = 0;
    if (perf.slow >= 2) {
      perf.bloom = false;
      this.field.setBloom(false);
    }
  }

  private frame(dt: number): void {
    this.watchPerformance(dt);
    const simDt = this.game.advance(dt, this.carry);
    for (const event of this.game.drainEvents()) {
      this.field.handleEvent(event);
      switch (event.type) {
        case 'sound':
          this.sound.play(event.key);
          break;
        case 'moneySpent':
          this.hud.moneySpent(event.amount);
          break;
        case 'towersChanged':
          if (this.selected && !this.game.towers.includes(this.selected)) this.selected = null;
          break;
        case 'mapLoaded':
          this.selected = null;
          this.cancelPointer();
          this.field.resetTiles();
          this.relayout();
          break;
        case 'waveStarted': {
          const last = event.wave === SPAWN.waves;
          const label = event.boss ? (last ? 'FINAL BOSS' : 'BOSS WAVE') : `WAVE ${event.wave}`;
          this.field.showBanner(label, event.boss ? rgb(1, 0.1, 0.1) : damageTypeColor(this.game.damageType));
          this.sound.music.stinger(event.boss ? 'boss' : 'wave');
          break;
        }
        case 'lifeLost':
          this.sound.music.stinger('lifeLost');
          if (typeof navigator.vibrate === 'function') navigator.vibrate(event.lives <= 3 ? [60, 40, 60] : 50);
          break;
        case 'win':
          this.onWin();
          break;
        case 'gameOver':
          this.sound.music.stinger('lose');
          this.panels.openEndGame({
            won: false,
            stars: 0,
            score: 0,
            newBest: false,
            lines: [FUNNY_MESSAGES[Math.floor(Math.random() * FUNNY_MESSAGES.length)]],
            next: null,
          });
          break;
        default:
          break;
      }
    }

    this.updateMusic();
    const paused = !this.game.playing;
    const building = this.drag !== null || this.armed !== null;
    const dimTarget = paused && !building ? 1 : 0;
    this.dim += Math.max(-dt * 6, Math.min(dt * 6, dimTarget - this.dim));
    this.field.update(simDt, dt, this.selected, this.ghost, this.dim);
    this.hud.update(dt, { tileMode: this.tileMode, menu: paused && !building, armed: this.armed });
  }

  /** The music follows the action: calm when paused, full when the map is crowded. */
  private updateMusic(): void {
    const game = this.game;
    let level = 0.12;
    if (game.playing) {
      const enemies = game.enemies.length;
      if (enemies === 0 && game.spawner.waiting) level = 0.3;
      else level = 0.5 + Math.min(0.25, enemies / 40) + (game.spawner.wave / SPAWN.waves) * 0.2;
      if (game.enemies.some((enemy) => enemy.mega)) level = 1;
    }
    this.sound.music.setIntensity(Math.min(1, level));
    this.sound.music.setSpeed(game.timeScale);
  }

  private onWin(): void {
    const game = this.game;
    const stars = game.lives >= game.maxLives ? 3 : game.lives >= game.maxLives / 2 ? 2 : 1;
    const ids = MAPS.map((m) => m.id);
    const index = ids.indexOf(this.progress.lastMap);
    const nextWasLocked = index >= 0 && index + 1 < MAPS.length && !this.progress.mapUnlocked(ids, index + 1);
    const reward = this.progress.winReward(this.progress.lastMap, stars, game.score);
    const lines = [`+${reward.points} upgrade points`];
    if (reward.booster) {
      lines.push(`+1 ${reward.booster} booster tile`);
      game.boosters[reward.booster]++;
      if (reward.firstBooster) this.panels.showTutorial(`${reward.booster}-booster`);
    }
    const next = index >= 0 && index + 1 < MAPS.length ? MAPS[index + 1] : null;
    if (next && nextWasLocked) lines.push(`New map: ${next.label}`);
    this.sound.music.stinger('win');
    this.field.celebrate(7);
    this.panels.openEndGame({ won: true, stars, score: game.score, newBest: reward.newBest, lines, next });
  }

  // ----------------------------------------------------------------- input

  private bindInput(canvas: HTMLCanvasElement): void {
    const point = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      this.sound.unlock();
      canvas.setPointerCapture(event.pointerId);
      const p = point(event);
      this.pointerDown(p.x, p.y, event.pointerId, event.pointerType !== 'mouse');
    });
    canvas.addEventListener('pointermove', (event) => {
      const p = point(event);
      this.pointerMove(p.x, p.y, event.pointerId, event.pointerType !== 'mouse');
    });
    canvas.addEventListener('pointerup', (event) => {
      const p = point(event);
      this.pointerUp(p.x, p.y, event.pointerId, event.pointerType !== 'mouse');
    });
    canvas.addEventListener('pointercancel', () => this.cancelPointer());
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('pointerleave', () => {
      if (!this.drag) this.ghost = null;
    });
    window.addEventListener('keydown', (event) => this.keyDown(event));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.cancelPointer();
    });
  }

  private keyDown(event: KeyboardEvent): void {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Escape') {
      if (this.panels.isOpen) this.panels.close();
      this.armed = null;
      this.selected = null;
      this.ghost = null;
      return;
    }
    if (this.panels.isOpen) return;
    this.sound.unlock();
    const towers: Record<string, TowerType> = { Digit1: 'circle', Digit2: 'square', Digit3: 'triangle' };
    const tower = towers[event.code];
    if (tower) {
      if (this.progress.towerUnlocked(tower)) this.arm(this.armed === tower ? null : tower);
      return;
    }
    switch (event.code) {
      case 'Space':
        event.preventDefault();
        this.activate('pause');
        break;
      case 'KeyQ':
      case 'Tab':
        event.preventDefault();
        this.activate('damage');
        break;
      case 'KeyN':
      case 'Enter':
        this.activate('wave');
        break;
      case 'KeyF':
        this.activate('time');
        break;
      case 'KeyU':
        if (this.selected) this.game.upgradeTower(this.selected);
        break;
      default:
        break;
    }
  }

  private arm(type: TowerType | null): void {
    this.armed = type;
    this.ghost = null;
    if (type) {
      this.tileMode = false;
      this.selected = null;
    }
  }

  /** Cell under the pointer. A finger aims one cell above itself, as in the original. */
  private cellAt(x: number, y: number, touch: boolean): Cell | null {
    const wx = screenToWorldX(this.layout, x);
    const wy = screenToWorldY(this.layout, y) + (touch ? CELL : 0);
    return this.game.grid.atPos(wx, wy);
  }

  pointerDown(x: number, y: number, pointer: number, touch: boolean): void {
    if (this.drag || this.press) return;
    const target = this.hud.hit(x, y);
    if (target) {
      if (target.startsWith('tower:')) {
        this.selected = null;
        this.drag = { kind: 'tower', type: target.slice(6) as TowerType, pointer };
        this.updateGhost(x, y, touch);
      } else if (target.startsWith('booster:')) {
        const booster = target.slice(8) as BoosterKind;
        if (this.game.boosters[booster] > 0) {
          this.selected = null;
          this.drag = { kind: 'booster', booster, pointer };
          this.updateGhost(x, y, touch);
        }
      } else {
        this.press = { kind: 'hud', target };
      }
      return;
    }
    if (this.hud.overBar(y)) return;
    if (this.selected && inRect(this.field.upgradeHit, x, y)) {
      this.press = { kind: 'upgrade' };
      return;
    }
    if (this.selected && inRect(this.field.sellHit, x, y)) {
      this.press = { kind: 'sell' };
      return;
    }
    const cell = this.cellAt(x, y, false);
    const tower = cell?.tower ?? null;
    if (tower) {
      this.press = { kind: 'tower', tower };
      this.game.pressTower(tower);
    } else if (this.armed && cell) {
      // Tap-to-build: the armed tower goes where the player taps.
      this.selected = null;
      this.game.placeTower(this.armed, cell);
      this.updateArmedGhost(x, y);
      this.press = { kind: 'armed' };
    } else {
      this.press = { kind: 'empty' };
    }
  }

  pointerMove(x: number, y: number, pointer: number, touch: boolean): void {
    if (this.drag) {
      if (this.drag.pointer === pointer) this.updateGhost(x, y, touch);
    } else if (this.armed && !touch) {
      this.updateArmedGhost(x, y);
    }
  }

  /** With a mouse, the armed tower follows the cursor. */
  private updateArmedGhost(x: number, y: number): void {
    const type = this.armed;
    if (!type || this.hud.overBar(y)) {
      this.ghost = null;
      return;
    }
    const cell = this.cellAt(x, y, false);
    if (!cell || cell.tower) {
      this.ghost = null;
      return;
    }
    const path = this.game.previewPath(cell);
    this.ghost = { kind: 'tower', type, cell, valid: this.game.canAfford(type) && path !== null, path };
  }

  pointerUp(x: number, y: number, pointer: number, touch: boolean): void {
    const drag = this.drag;
    if (drag) {
      if (drag.pointer !== pointer) return;
      this.drag = null;
      this.ghost = null;
      if (drag.kind === 'tower' && this.hud.hit(x, y) === `tower:${drag.type}`) {
        // Released on the button itself: a tap, which arms the tower.
        this.arm(this.armed === drag.type ? null : drag.type);
        return;
      }
      const cell = this.cellAt(x, y, touch);
      if (drag.kind === 'tower') this.game.placeTower(drag.type, cell);
      else this.game.placeBooster(drag.booster, cell);
      return;
    }
    const press = this.press;
    this.press = null;
    if (!press) return;
    switch (press.kind) {
      case 'hud':
        if (this.hud.hit(x, y) === press.target) this.activate(press.target);
        break;
      case 'upgrade':
        if (this.selected && inRect(this.field.upgradeHit, x, y)) {
          this.game.upgradeTower(this.selected);
          this.selected = null;
        }
        break;
      case 'sell':
        if (this.selected && inRect(this.field.sellHit, x, y)) {
          this.game.sellTower(this.selected);
          this.selected = null;
        }
        break;
      case 'tower': {
        // A long press on an ion tower discharges it instead of selecting it.
        const charging = press.tower.charging;
        this.game.releaseTower(press.tower);
        if (!charging && this.game.towers.includes(press.tower)) {
          this.selected = this.selected === press.tower ? null : press.tower;
        }
        break;
      }
      case 'armed':
        break;
      case 'empty':
        this.selected = null;
        break;
    }
  }

  private cancelPointer(): void {
    if (this.press?.kind === 'tower') this.game.releaseTower(this.press.tower);
    this.press = null;
    this.drag = null;
    this.ghost = null;
  }

  private updateGhost(x: number, y: number, touch: boolean): void {
    const drag = this.drag;
    if (!drag) return;
    const cell = this.cellAt(x, y, touch);
    if (drag.kind === 'tower') {
      const path = this.game.previewPath(cell);
      this.ghost = { kind: 'tower', type: drag.type, cell, valid: this.game.canAfford(drag.type) && path !== null, path };
    } else {
      this.ghost = { kind: 'booster', booster: drag.booster, cell, valid: this.game.canPlaceBooster(drag.booster, cell) };
    }
  }

  activate(target: HudTarget): void {
    const blip = () => this.sound.play('ButtonClick');
    switch (target) {
      case 'tiles':
        this.tileMode = !this.tileMode;
        this.armed = null;
        break;
      case 'damage':
        this.game.damageType = this.progress.nextDamageType(this.game.damageType);
        break;
      case 'time':
        this.game.selectNextTimeScale();
        blip();
        break;
      case 'wave':
        this.game.startNextWave();
        blip();
        break;
      case 'pause':
        this.game.togglePlayPause();
        blip();
        break;
      case 'menu:settings':
        blip();
        this.panels.openSettings();
        break;
      case 'menu:maps':
        blip();
        this.panels.openMaps();
        break;
      case 'menu:upgrades':
        blip();
        this.panels.openUpgrades();
        break;
      case 'menu:guide':
        blip();
        this.panels.openGuide();
        break;
      default:
        break;
    }
  }
}
