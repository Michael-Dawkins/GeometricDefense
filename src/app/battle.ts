import { signal } from '@preact/signals';
import type { Application } from 'pixi.js';
import type { AudioManager, Sfx } from '../audio/audio';
import { mapData } from '../data/maps';
import type { Profile } from '../meta/profile';
import { FieldView, type Ghost } from '../render/field';
import { type Insets, type Layout, computeLayout, screenToWorldX, screenToWorldY } from '../render/layout';
import { damageTypeColor, rgb } from '../sim/color';
import { Game, type GameStats } from '../sim/game';
import {
  CELL,
  type AbilityId,
  type BoosterKind,
  type Cell,
  type DamageType,
  type Evolution,
  type GameEvent,
  type Targeting,
  type Tower,
  type TowerType,
} from '../sim/types';
import { EVOLVE_COST, MAX_TOWER_LEVEL, SPAWN, TOWER_COST } from '../sim/values';
import { type Mission, actOf } from '../story/campaign';
import type { Line } from '../story/cast';
import { BARKS, type BarkKind, type Comm, MISSION_SCRIPTS, type Trigger } from '../story/script';

export interface TowerInfo {
  id: number;
  type: TowerType;
  energy: DamageType;
  level: number;
  evolution: Evolution | null;
  dps: number;
  dpsLabel: string;
  range: number;
  bonuses: string[];
  upgradeCost: number | null;
  canUpgrade: boolean;
  /** The two specialisations on offer, when the tower is ready and the Lab allows it. */
  evolutions: Evolution[] | null;
  evolveCost: number;
  canEvolve: boolean;
  /** Level 4 but the evolution has not been researched yet. */
  evolveLocked: boolean;
  sellValue: number;
  targeting: Targeting;
  canTarget: boolean;
  /** Ion charge from 0 to 1, or null for other energies. */
  charge: number | null;
  jammed: boolean;
}

export interface HudSnapshot {
  money: number;
  lives: number;
  maxLives: number;
  wave: number;
  waves: number;
  endless: boolean;
  /** Share of the current wave still to spawn, from 1 to 0. */
  waveLeft: number;
  enemies: number;
  countdown: number | null;
  countdownMax: number;
  earlyBonus: number;
  canStartWave: boolean;
  nextIsBoss: boolean;
  playing: boolean;
  finished: boolean;
  timeScale: number;
  combo: number;
  comboMultiplier: number;
  energy: DamageType;
  energies: DamageType[];
  towers: { type: TowerType; cost: number; affordable: boolean }[];
  abilities: { id: AbilityId; wait: number; cooldown: number; active: boolean }[];
  boosters: Record<BoosterKind, number>;
  boss: { name: string; ratio: number; shielded: boolean } | null;
  armed: TowerType | null;
  armedBooster: BoosterKind | null;
  aiming: AbilityId | null;
  selected: TowerInfo | null;
}

export interface BattleResult {
  won: boolean;
  mission: Mission;
  endless: boolean;
  stats: GameStats;
  lives: number;
  maxLives: number;
  seconds: number;
  score: number;
  wave: number;
}

type Drag = { kind: 'tower'; type: TowerType } | { kind: 'booster'; booster: BoosterKind };
type Press = { kind: 'tower'; tower: Tower } | { kind: 'empty' } | { kind: 'done' };

const ABILITY_SFX: Record<AbilityId, Sfx> = {
  overclock: 'ability-overclock',
  stasis: 'ability-stasis',
  lance: 'lance-charge',
  aegis: 'ability-aegis',
};

/** Runs a mission: the simulation, its view, the player's input, the comms and the music. */
export class Battle {
  readonly game = new Game();
  readonly field: FieldView;
  readonly hud = signal<HudSnapshot | null>(null);
  /** The line currently spoken over the battle, if any. */
  readonly comm = signal<Line | null>(null);
  onFinish: (result: BattleResult) => void = () => undefined;

  private mission: Mission | null = null;
  private endless = false;
  private active = false;
  private layout: Layout | null = null;
  private insets: Insets = { top: 60, bottom: 120, left: 0, right: 0 };
  private selected: Tower | null = null;
  private armed: TowerType | null = null;
  private armedBooster: BoosterKind | null = null;
  private aiming: AbilityId | null = null;
  private ghost: Ghost | null = null;
  private drag: Drag | null = null;
  private press: Press | null = null;
  private readonly carry = { value: 0 };
  private snapshotAge = 1;
  private dirty = true;
  private slowLeft = 0;
  private endTimer: number | null = null;
  private evolutions: TowerType[] = [];
  private targetingUnlocked = false;
  private towersAllowed: TowerType[] = [];
  private energiesAllowed: DamageType[] = [];

  private commQueue: Line[] = [];
  private speaking = false;
  private fired = new Set<string>();
  private barkAt: Partial<Record<BarkKind, number>> = {};
  private clock = 0;
  private perf = { time: 0, frames: 0, slow: 0, on: true };

  constructor(
    private readonly pixi: Application,
    private readonly audio: AudioManager,
    private readonly profile: Profile,
  ) {
    this.game.loadMap(mapData('flappy'));
    this.game.drainEvents();
    this.field = new FieldView(this.game);
    pixi.stage.addChild(this.field.back, this.field.world, this.field.overlay);
    pixi.stage.visible = false;
    pixi.renderer.on('resize', () => this.relayout());
    this.bindInput(pixi.canvas);
    pixi.ticker.add((ticker) => this.frame(ticker.deltaMS / 1000));
  }

  // ------------------------------------------------------------------ flow

  start(mission: Mission, endless = false): void {
    this.mission = mission;
    this.endless = endless;
    const loadout = this.profile.loadout(mission);
    this.towersAllowed = loadout.towers;
    this.energiesAllowed = loadout.energies;
    this.evolutions = loadout.evolutions;
    this.targetingUnlocked = loadout.targeting;
    this.game.loadMap(mapData(mission.map), () => this.profile.gameSetup(mission, endless));
    this.game.damageType = this.energiesAllowed[0] ?? 'antimatter';
    this.game.timeScale = 1;
    this.game.drainEvents();
    this.resetState();
    const act = actOf(mission);
    this.field.setBackdrop(`battle-${mission.id}`, act.battle);
    this.field.setEffects(!this.profile.settings.reducedEffects && this.perf.on);
    this.audio.music(mission.rules.finalBoss ? 'act4' : act.music);
    this.audio.setIntensity(0.15);
    this.active = true;
    this.pixi.stage.visible = true;
    this.relayout();
    this.refresh();
  }

  /** Same mission again, from the start. */
  restart(): void {
    if (this.mission) this.start(this.mission, this.endless);
  }

  stop(): void {
    this.active = false;
    this.pixi.stage.visible = false;
    this.clearComms();
    if (this.endTimer !== null) clearTimeout(this.endTimer);
    this.endTimer = null;
    this.hud.value = null;
  }

  private resetState(): void {
    this.selected = null;
    this.armed = null;
    this.armedBooster = null;
    this.aiming = null;
    this.ghost = null;
    this.drag = null;
    this.press = null;
    this.carry.value = 0;
    this.slowLeft = 0;
    this.fired = new Set();
    this.barkAt = {};
    this.clearComms();
    if (this.endTimer !== null) clearTimeout(this.endTimer);
    this.endTimer = null;
    this.field.reset();
  }

  setInsets(insets: Insets): void {
    const same = (Object.keys(insets) as (keyof Insets)[]).every((k) => Math.abs(insets[k] - this.insets[k]) < 1);
    if (same) return;
    this.insets = insets;
    this.relayout();
  }

  private relayout(): void {
    if (!this.active) return;
    const { width, height } = this.pixi.screen;
    this.layout = computeLayout(width, height, this.game.grid.width, this.game.grid.height, this.insets);
    this.field.setLayout(this.layout);
  }

  // ----------------------------------------------------------------- frame

  private frame(dt: number): void {
    if (!this.active || !this.layout) return;
    this.clock += dt;
    this.watchPerformance(dt);
    const game = this.game;
    let slow = 1;
    if (this.slowLeft > 0) {
      this.slowLeft -= dt;
      slow = 0.22;
    }
    const simDt = game.advance(dt, this.carry, slow);
    for (const event of game.drainEvents()) {
      this.field.handleEvent(event);
      this.handleEvent(event);
    }
    this.updateMusic();
    this.field.update(simDt, dt, this.selected, this.ghost);
    this.snapshotAge += dt;
    if (this.dirty || this.snapshotAge > 0.12) this.refresh();
  }

  /** Drops the glow pass when the device cannot keep up. */
  private watchPerformance(dt: number): void {
    const perf = this.perf;
    if (!perf.on || document.hidden) return;
    perf.time += dt;
    perf.frames++;
    if (perf.time < 2) return;
    perf.slow = perf.frames / perf.time < 30 ? perf.slow + 1 : 0;
    perf.time = perf.frames = 0;
    if (perf.slow >= 3) {
      perf.on = false;
      this.field.setEffects(false);
    }
  }

  private updateMusic(): void {
    const game = this.game;
    let level = 0.15;
    if (game.playing) {
      const enemies = game.enemies.length;
      if (enemies === 0 && game.spawner.waiting) level = 0.32;
      else level = 0.55 + Math.min(0.25, enemies / 40) + (game.spawner.wave / Math.max(1, game.rules.waves)) * 0.2;
      if (game.enemies.some((enemy) => enemy.mega || enemy.final)) level = 1;
    }
    this.audio.setIntensity(Math.min(1, level));
    this.audio.setSpeed(game.timeScale);
  }

  private handleEvent(event: GameEvent): void {
    const game = this.game;
    this.dirty = true;
    switch (event.type) {
      case 'sound':
        this.audio.sfx(event.key);
        break;
      case 'towersChanged':
        if (this.selected && !game.towers.includes(this.selected)) this.selected = null;
        break;
      case 'waveStarted': {
        const last = !game.rules.endless && event.wave === game.rules.waves;
        const final = last && game.rules.finalBoss;
        const label = final ? 'MERIDIAN' : event.boss ? 'GIANT INBOUND' : `WAVE ${event.wave}`;
        const sub = final ? 'FINAL WAVE' : last ? 'FINAL WAVE' : event.bonus > 0 ? `EARLY CALL  +${event.bonus}` : '';
        this.field.showBanner(label, event.boss ? rgb(1, 0.1, 0.1) : damageTypeColor(game.damageType), sub);
        this.audio.sfx('wave-start');
        if (!this.trigger({ on: 'wave', wave: event.wave }) && last) this.bark('finalWave');
        break;
      }
      case 'waveCleared':
        this.trigger({ on: 'waveCleared', wave: event.wave });
        break;
      case 'enemySpawned':
        if (event.enemy.final) {
          this.audio.sfx('boss-arrive');
          this.audio.music('boss');
          this.trigger({ on: 'bossSpawn' });
        } else if (event.enemy.mega) {
          this.audio.sfx('boss-arrive');
          if (!this.trigger({ on: 'megaSpawn' })) this.bark('mega');
        }
        break;
      case 'enemyDied':
        if (event.mega || event.final) {
          this.slowLeft = event.final ? 2.2 : 0.9;
          if (event.mega) this.trigger({ on: 'megaDead' });
        }
        break;
      case 'lifeLost':
        this.audio.stinger('lifeLost');
        if (typeof navigator.vibrate === 'function') navigator.vibrate(event.lives <= 3 ? [60, 40, 60] : 50);
        if (!this.trigger({ on: 'firstLeak' })) {
          if (event.lives <= 3 && event.lives > 0) this.bark('lowLives', 45);
          else this.bark('lifeLost', 25, 0.5);
        }
        break;
      case 'ability':
        this.audio.sfx(ABILITY_SFX[event.id]);
        this.trigger({ on: 'firstAbility' });
        break;
      case 'lanceImpact':
        this.audio.sfx('lance-impact');
        break;
      case 'evolved':
        this.audio.sfx('evolve');
        this.bark('evolved', 60);
        break;
      case 'combo':
        if (event.count >= 10) this.bark('combo', 40);
        break;
      case 'bossPhase':
        this.audio.sfx('boss-phase');
        this.trigger({ on: 'bossPhase', phase: event.phase });
        break;
      case 'jammed':
        this.audio.sfx('glitch');
        this.trigger({ on: 'jammed' });
        break;
      case 'win':
        this.field.celebrate(6);
        this.audio.jingle('victory');
        this.end(true, 2600);
        break;
      case 'gameOver':
        this.audio.jingle('defeat');
        this.end(false, 1400);
        break;
      default:
        break;
    }
  }

  private end(won: boolean, delay: number): void {
    const mission = this.mission;
    if (!mission) return;
    const game = this.game;
    const result: BattleResult = {
      won,
      mission,
      endless: this.endless,
      stats: structuredClone(game.stats),
      lives: game.lives,
      maxLives: game.maxLives,
      seconds: game.time,
      score: game.score,
      wave: game.spawner.wave,
    };
    this.selected = null;
    this.armed = null;
    this.aiming = null;
    this.ghost = null;
    this.endTimer = window.setTimeout(() => {
      this.endTimer = null;
      this.clearComms();
      this.onFinish(result);
    }, delay);
  }

  // ----------------------------------------------------------------- comms

  private triggerKey(trigger: Trigger): string {
    return JSON.stringify(trigger);
  }

  /** Plays the mission's lines tied to an event, once. Returns whether there were any. */
  private trigger(when: Trigger): boolean {
    if (!this.mission || this.endless) return false;
    const key = this.triggerKey(when);
    if (this.fired.has(key)) return false;
    const comm: Comm | undefined = MISSION_SCRIPTS[this.mission.id]?.comms.find((c) => this.triggerKey(c.when) === key);
    if (!comm) return false;
    this.fired.add(key);
    this.commQueue.push(...comm.lines);
    this.pump();
    return true;
  }

  /** A generic remark, at most once every `cooldown` seconds, and never over story lines. */
  private bark(kind: BarkKind, cooldown = 30, chance = 1): void {
    if (this.speaking || this.commQueue.length > 0) return;
    const last = this.barkAt[kind] ?? -Infinity;
    if (this.clock - last < cooldown || Math.random() > chance) return;
    this.barkAt[kind] = this.clock;
    const lines = BARKS[kind];
    this.commQueue.push(lines[Math.floor(Math.random() * lines.length)]);
    this.pump();
  }

  private pump(): void {
    if (this.speaking) return;
    const line = this.commQueue.shift();
    if (!line) {
      this.comm.value = null;
      return;
    }
    this.speaking = true;
    this.comm.value = line;
    this.audio.sfx('comms-open');
    const token = this.fired;
    void this.audio.speak(line).then(() => {
      if (token !== this.fired) return; // another mission started meanwhile
      window.setTimeout(() => {
        if (token !== this.fired) return;
        this.speaking = false;
        this.pump();
      }, 350);
    });
  }

  private clearComms(): void {
    this.commQueue = [];
    this.speaking = false;
    this.comm.value = null;
    this.audio.stopVoice();
  }

  // -------------------------------------------------------------- snapshot

  private towerInfo(tower: Tower): TowerInfo {
    const game = this.game;
    const maxed = tower.level === MAX_TOWER_LEVEL && tower.evolution === null;
    const researched = this.evolutions.includes(tower.type);
    return {
      id: tower.id,
      type: tower.type,
      energy: tower.damageType,
      level: tower.level,
      evolution: tower.evolution,
      dps: Math.round(game.towerDps(tower) * 10) / 10,
      dpsLabel: game.towerDpsLabel(tower),
      range: Math.round(game.towerCellRange(tower) * 10) / 10,
      bonuses: game.towerBonuses(tower),
      upgradeCost: tower.level < MAX_TOWER_LEVEL ? Math.floor(tower.upgradeCost) : null,
      canUpgrade: game.canUpgrade(tower),
      evolutions: maxed && researched ? game.evolutionsFor(tower) : null,
      evolveCost: EVOLVE_COST[tower.type],
      canEvolve: maxed && researched && game.canEvolve(tower),
      evolveLocked: maxed && !researched,
      sellValue: game.sellValue(tower),
      targeting: tower.targeting,
      canTarget: this.targetingUnlocked && tower.type !== 'square',
      charge: tower.damageType === 'ion' ? Math.min(1, tower.charge / game.maxCharge(tower)) : null,
      jammed: game.time < tower.jammedUntil,
    };
  }

  private refresh(): void {
    const game = this.game;
    const s = game.spawner;
    this.snapshotAge = 0;
    this.dirty = false;
    const boss = game.enemies.find((e) => e.final) ?? game.enemies.find((e) => e.mega);
    this.hud.value = {
      money: game.money,
      lives: game.lives,
      maxLives: game.maxLives,
      wave: s.wave,
      waves: game.rules.waves,
      endless: game.rules.endless,
      waveLeft: s.waiting || s.total === 0 ? 0 : 1 - s.progress / s.total,
      enemies: game.enemies.length,
      countdown: s.countdown,
      countdownMax: SPAWN.countdown,
      earlyBonus: game.earlyBonus,
      canStartWave: game.canStartWave,
      nextIsBoss: game.isMegaWave(s.wave + 1),
      playing: game.playing,
      finished: game.finished,
      timeScale: game.timeScale,
      combo: game.time <= game.combo.until ? game.combo.count : 0,
      comboMultiplier: game.comboMultiplier,
      energy: game.damageType,
      energies: this.energiesAllowed,
      towers: this.towersAllowed.map((type) => ({ type, cost: TOWER_COST[type], affordable: game.canAfford(type) })),
      abilities: game.rules.abilities.map((id) => ({
        id,
        wait: game.abilityWait(id),
        cooldown: game.abilityCooldown(id),
        active:
          (id === 'overclock' && game.overclocked) ||
          (id === 'aegis' && game.time < game.aegisUntil) ||
          (id === 'lance' && game.strikes.length > 0),
      })),
      boosters: { ...game.boosters },
      boss: boss
        ? { name: boss.final ? 'MERIDIAN' : 'GIANT', ratio: Math.max(0, boss.hp / boss.maxHp), shielded: game.time < boss.invulnerableUntil }
        : null,
      armed: this.armed,
      armedBooster: this.armedBooster,
      aiming: this.aiming,
      selected: this.selected ? this.towerInfo(this.selected) : null,
    };
  }

  // --------------------------------------------------------------- actions

  private click(): void {
    this.audio.sfx('ui-click');
    this.dirty = true;
  }

  togglePause(): void {
    if (this.game.finished) return;
    this.game.togglePlayPause();
    this.click();
  }

  get paused(): boolean {
    return !this.game.playing;
  }

  startWave(): void {
    this.game.startNextWave();
    this.dirty = true;
  }

  cycleSpeed(): void {
    this.game.selectNextTimeScale();
    this.click();
  }

  setEnergy(energy: DamageType): void {
    if (!this.energiesAllowed.includes(energy)) return;
    this.game.damageType = energy;
    this.click();
  }

  cycleEnergy(): void {
    const list = this.energiesAllowed;
    if (list.length < 2) return;
    this.setEnergy(list[(list.indexOf(this.game.damageType) + 1) % list.length]);
  }

  /** Picks a tower for tap-to-build; picking it again puts it away. */
  arm(type: TowerType | null): void {
    if (type && !this.towersAllowed.includes(type)) return;
    this.armed = this.armed === type ? null : type;
    this.armedBooster = null;
    this.aiming = null;
    this.ghost = null;
    if (this.armed) this.selected = null;
    this.click();
  }

  armBooster(kind: BoosterKind): void {
    if (this.game.boosters[kind] <= 0) return;
    this.armedBooster = this.armedBooster === kind ? null : kind;
    this.armed = null;
    this.aiming = null;
    this.ghost = null;
    this.click();
  }

  useAbility(id: AbilityId): void {
    if (!this.game.canUseAbility(id)) return;
    if (id === 'lance') {
      // The lance needs a target: the next tap on the field chooses it.
      this.aiming = this.aiming === 'lance' ? null : 'lance';
      this.armed = null;
      this.armedBooster = null;
      this.ghost = null;
      this.click();
      return;
    }
    this.game.useAbility(id);
    this.dirty = true;
  }

  cancel(): void {
    this.armed = null;
    this.armedBooster = null;
    this.aiming = null;
    this.selected = null;
    this.ghost = null;
    this.dirty = true;
  }

  upgradeSelected(): void {
    if (this.selected && this.game.upgradeTower(this.selected)) this.dirty = true;
  }

  evolveSelected(evolution: Evolution): void {
    if (this.selected && this.evolutions.includes(this.selected.type) && this.game.evolveTower(this.selected, evolution)) {
      this.dirty = true;
    }
  }

  sellSelected(): void {
    if (!this.selected) return;
    this.game.sellTower(this.selected);
    this.selected = null;
    this.dirty = true;
  }

  setTargeting(mode: Targeting): void {
    if (this.selected && this.targetingUnlocked) {
      this.game.setTargeting(this.selected, mode);
      this.click();
    }
  }

  dischargeSelected(): void {
    if (this.selected && this.game.discharge(this.selected)) this.dirty = true;
  }

  // ----------------------------------------------------------------- input

  private bindInput(canvas: HTMLCanvasElement): void {
    const point = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !this.active) return;
      this.audio.unlock();
      const p = point(event);
      this.pointerDown(p.x, p.y);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!this.active || this.drag) return;
      const p = point(event);
      this.hover(p.x, p.y, event.pointerType !== 'mouse');
    });
    canvas.addEventListener('pointerup', (event) => {
      if (!this.active) return;
      const p = point(event);
      this.pointerUp(p.x, p.y);
    });
    canvas.addEventListener('pointercancel', () => this.releasePress());
    canvas.addEventListener('pointerleave', () => {
      if (!this.drag) this.ghost = null;
    });
    canvas.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      this.cancel();
    });
    // A drag started on a tower card (HTML) continues over the canvas.
    window.addEventListener('pointermove', (event) => {
      if (this.drag) this.dragMove(event.clientX, event.clientY, event.pointerType !== 'mouse');
    });
    window.addEventListener('pointerup', (event) => {
      if (this.drag) this.dragEnd(event.clientX, event.clientY, event.pointerType !== 'mouse');
    });
    window.addEventListener('pointercancel', () => {
      this.drag = null;
      this.ghost = null;
    });
  }

  /** Cell under a screen point. A finger aims one cell above itself while dragging. */
  private cellAt(x: number, y: number, lift: boolean): Cell | null {
    if (!this.layout) return null;
    const wx = screenToWorldX(this.layout, x);
    const wy = screenToWorldY(this.layout, y) + (lift ? CELL : 0);
    return this.game.grid.atPos(wx, wy);
  }

  private towerGhost(type: TowerType, cell: Cell | null): Ghost {
    const paths = this.game.previewPaths(cell);
    return { kind: 'tower', type, cell, valid: this.game.canAfford(type) && paths !== null && !cell?.tower, paths };
  }

  /** Called by a tower card or a booster chip when a drag starts on it. */
  beginDrag(drag: Drag): void {
    this.audio.unlock();
    this.drag = drag;
    this.selected = null;
    this.aiming = null;
    this.dirty = true;
  }

  private dragMove(x: number, y: number, touch: boolean): void {
    const drag = this.drag;
    if (!drag) return;
    const cell = this.cellAt(x, y, touch);
    this.ghost =
      drag.kind === 'tower'
        ? this.towerGhost(drag.type, cell)
        : { kind: 'booster', booster: drag.booster, cell, valid: this.game.canPlaceBooster(drag.booster, cell) };
  }

  private dragEnd(x: number, y: number, touch: boolean): void {
    const drag = this.drag;
    this.drag = null;
    const hadGhost = this.ghost !== null && (this.ghost.kind === 'lance' || this.ghost.cell !== null);
    this.ghost = null;
    if (!drag || !hadGhost) return;
    const cell = this.cellAt(x, y, touch);
    if (drag.kind === 'tower') this.game.placeTower(drag.type, cell);
    else this.game.placeBooster(drag.booster, cell);
    this.dirty = true;
  }

  private hover(x: number, y: number, touch: boolean): void {
    if (!this.layout) return;
    if (this.aiming === 'lance') {
      this.ghost = { kind: 'lance', x: screenToWorldX(this.layout, x), y: screenToWorldY(this.layout, y) };
      return;
    }
    if (touch) return;
    const cell = this.cellAt(x, y, false);
    if (this.armed) {
      this.ghost = cell && !cell.tower ? this.towerGhost(this.armed, cell) : null;
    } else if (this.armedBooster) {
      this.ghost = cell
        ? { kind: 'booster', booster: this.armedBooster, cell, valid: this.game.canPlaceBooster(this.armedBooster, cell) }
        : null;
    }
  }

  private pointerDown(x: number, y: number): void {
    if (!this.layout || this.drag) return;
    const game = this.game;
    if (this.aiming === 'lance') {
      game.useAbility('lance', screenToWorldX(this.layout, x), screenToWorldY(this.layout, y));
      this.aiming = null;
      this.ghost = null;
      this.press = { kind: 'done' };
      this.dirty = true;
      return;
    }
    const cell = this.cellAt(x, y, false);
    const tower = cell?.tower ?? null;
    if (this.armedBooster && cell) {
      if (game.placeBooster(this.armedBooster, cell) && game.boosters[this.armedBooster] <= 0) this.armedBooster = null;
      this.press = { kind: 'done' };
      this.dirty = true;
      return;
    }
    if (tower) {
      this.press = { kind: 'tower', tower };
      game.pressTower(tower);
    } else if (this.armed && cell) {
      // Tap-to-build: the armed tower goes where the player taps.
      this.selected = null;
      game.placeTower(this.armed, cell);
      this.press = { kind: 'done' };
      this.dirty = true;
    } else {
      this.press = { kind: 'empty' };
    }
  }

  private pointerUp(_x: number, _y: number): void {
    const press = this.press;
    this.press = null;
    if (!press) return;
    if (press.kind === 'tower') {
      // A long press on an ion tower discharges it instead of selecting it.
      const charging = press.tower.charging;
      this.game.releaseTower(press.tower);
      if (!charging && this.game.towers.includes(press.tower)) {
        this.selected = this.selected === press.tower ? null : press.tower;
        if (this.selected) this.armed = null;
        this.audio.sfx('ui-click');
      }
    } else if (press.kind === 'empty') {
      this.selected = null;
    }
    this.dirty = true;
  }

  private releasePress(): void {
    if (this.press?.kind === 'tower') this.game.releaseTower(this.press.tower);
    this.press = null;
  }

  /** Keyboard shortcuts during a battle. Returns whether the key was used. */
  key(code: string): boolean {
    if (!this.active) return false;
    const towers: Record<string, TowerType> = { Digit1: 'circle', Digit2: 'square', Digit3: 'triangle' };
    const abilities: Record<string, number> = { KeyZ: 0, KeyX: 1, KeyC: 2, KeyV: 3 };
    if (towers[code]) {
      this.arm(towers[code]);
      return true;
    }
    if (code in abilities) {
      const id = this.game.rules.abilities[abilities[code]];
      if (id) this.useAbility(id);
      return true;
    }
    switch (code) {
      case 'Space':
        this.togglePause();
        return true;
      case 'KeyQ':
      case 'Tab':
        this.cycleEnergy();
        return true;
      case 'KeyN':
      case 'Enter':
        this.startWave();
        return true;
      case 'KeyF':
        this.cycleSpeed();
        return true;
      case 'KeyU':
        this.upgradeSelected();
        return true;
      case 'Escape':
        this.cancel();
        return true;
      default:
        return false;
    }
  }
}
