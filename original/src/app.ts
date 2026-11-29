import type { Application } from 'pixi.js';
import { Sound } from './audio';
import { findMap } from './data/maps';
import type { Progress, UpgradeName } from './meta/progress';
import { FieldView, type Ghost, inRect } from './render/field';
import { type HudTarget, HudView } from './render/hud';
import { type Layout, computeLayout, screenToWorldX, screenToWorldY } from './render/layout';
import { Game } from './sim/game';
import { CELL, type BoosterKind, type Cell, type Tower, type TowerType } from './sim/types';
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
    progress.onChange(() => {
      this.sound.enabled = progress.soundEnabled;
    });

    this.game.loadMap(findMap(progress.lastMap).data, () => ({ ...progress.boosters }));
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
    this.game.loadMap(map.data);
  }

  private resetProgress(): void {
    this.progress.reset();
    this.game.damageType = 'antimatter';
    this.tileMode = false;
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
        case 'win':
          this.onWin();
          break;
        case 'gameOver':
          this.panels.openEndGame(false, FUNNY_MESSAGES[Math.floor(Math.random() * FUNNY_MESSAGES.length)]);
          break;
        default:
          break;
      }
    }

    const paused = !this.game.playing;
    const dimTarget = paused && !this.drag ? 1 : 0;
    this.dim += Math.max(-dt * 6, Math.min(dt * 6, dimTarget - this.dim));
    this.field.update(simDt, dt, this.selected, this.ghost, this.dim);
    this.hud.update(dt, { tileMode: this.tileMode, menu: paused && !this.drag });
  }

  private onWin(): void {
    const reward = this.progress.winReward();
    let message: string;
    if (reward.kind === 'points') {
      message = `You won ${reward.amount} upgrade points!`;
    } else {
      message = `You won 1 ${reward.booster} booster!`;
      this.game.boosters[reward.booster]++;
      if (reward.first) this.panels.showTutorial(`${reward.booster}-booster`);
    }
    this.panels.openEndGame(true, message);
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
    window.addEventListener('keydown', (event) => {
      if (event.code !== 'Space' || event.repeat || this.panels.isOpen) return;
      event.preventDefault();
      this.sound.unlock();
      this.activate('pause');
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.cancelPointer();
    });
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
    const tower = this.cellAt(x, y, false)?.tower ?? null;
    if (tower) {
      this.press = { kind: 'tower', tower };
      this.game.pressTower(tower);
    } else {
      this.press = { kind: 'empty' };
    }
  }

  pointerMove(x: number, y: number, pointer: number, touch: boolean): void {
    if (this.drag && this.drag.pointer === pointer) this.updateGhost(x, y, touch);
  }

  pointerUp(x: number, y: number, pointer: number, touch: boolean): void {
    const drag = this.drag;
    if (drag) {
      if (drag.pointer !== pointer) return;
      const cell = this.cellAt(x, y, touch);
      if (drag.kind === 'tower') this.game.placeTower(drag.type, cell);
      else this.game.placeBooster(drag.booster, cell);
      this.drag = null;
      this.ghost = null;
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
      const valid = this.game.canAfford(drag.type) && this.game.canPlaceTower(cell);
      this.ghost = { kind: 'tower', type: drag.type, cell, valid };
    } else {
      this.ghost = { kind: 'booster', booster: drag.booster, cell, valid: this.game.canPlaceBooster(drag.booster, cell) };
    }
  }

  activate(target: HudTarget): void {
    const blip = () => this.sound.play('ButtonClick');
    switch (target) {
      case 'tiles':
        this.tileMode = !this.tileMode;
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
      default:
        break;
    }
  }
}
