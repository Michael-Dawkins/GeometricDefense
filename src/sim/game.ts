import { damageTypeColor, neonPair } from './color';
import { beamOverlapsBox, boxesOverlap, circleOverlapsBox } from './geom';
import { Grid, type MapData } from './grid';
import { type GameSetup, type MissionRules, type Perks, defaultSetup } from './rules';
import {
  CELL,
  type AbilityId,
  type BoosterKind,
  type Bullet,
  type Cell,
  type DamageType,
  type Enemy,
  type EnemyType,
  type Evolution,
  type GameEvent,
  type Laser,
  type SoundKey,
  type Targeting,
  type Tower,
  type TowerType,
} from './types';
import {
  ABILITIES,
  BULLET,
  COMBO,
  DAMAGE_BOOSTER_BONUS,
  DAMAGE_TYPE_BONUS,
  ENEMY,
  ENEMY_KINDS,
  EVOLUTIONS,
  EVOLUTION_STATS,
  EVOLVE_COST,
  EVOLVE_LEVEL,
  FINAL_BOSS,
  INFERNO,
  ION,
  ION_BULLET,
  ION_LASER,
  ION_LINK_SHARE,
  ION_SQUARE_MULTIPLIER,
  LANCE,
  LASER,
  LASER_BOX,
  MARK,
  MAX_TOWER_LEVEL,
  OVERCLOCK_RATE,
  PLASMA_BOOST,
  PLASMA_BOOST_PER_LEVEL,
  QUAKE,
  RANGE_BOOSTER_BONUS,
  SHARD,
  SPAWN,
  TOWER_COST,
  TOWER_LEVELS,
  TOWER_SCALE,
  TOWER_UPGRADE_COST,
  TRINITY_BONUS,
  WARDEN,
} from './values';

export type { GameSetup } from './rules';

/** Fixed simulation step, in seconds of game time. */
export const STEP = 1 / 60;

/** Half side of the trigger box that lights a tile up when an enemy walks in. */
const TILE_TRIGGER_HALF = (1.2 * 0.1954) / 2;

const LASER_MOUNT = 0.2 * TOWER_SCALE;
/** Beam directions relative to where the triangle points. */
const BEAMS: Record<'normal' | 'prism' | 'railgun', number[]> = {
  normal: [0, 120, -120],
  prism: [0, 60, 120, 180, -120, -60],
  railgun: [0],
};

interface SpawnSpec {
  type: EnemyType;
  elite: boolean;
  mega: boolean;
  final: boolean;
}

export interface SpawnerState {
  /** No wave is spawning: the next one can be called. */
  waiting: boolean;
  wave: number;
  progress: number;
  total: number;
  nextSpawn: number;
  baseLife: number;
  /** Enemies still to come in the current wave. */
  queue: SpawnSpec[];
  /** Seconds before the next wave starts by itself, or null when it waits for the player. */
  countdown: number | null;
  /** Last wave whose enemies have all been dealt with. */
  cleared: number;
  spawned: number;
}

/** What happened during the game, for objectives, the debrief and the taunts. */
export interface GameStats {
  built: Record<TowerType, number>;
  types: Record<DamageType, number>;
  sold: number;
  upgrades: number;
  evolutions: number;
  abilities: number;
  leaks: number;
  kills: number;
  bestCombo: number;
  peakTowers: number;
  /** Waves called before their countdown ended. */
  earlyCalls: number;
  /** A tower touching both other shapes existed at some point. */
  trinity: boolean;
  /** Ion charges released. */
  discharges: number;
  used: Record<AbilityId, number>;
}

function newStats(): GameStats {
  return {
    built: { circle: 0, square: 0, triangle: 0 },
    types: { antimatter: 0, plasma: 0, ion: 0 },
    sold: 0,
    upgrades: 0,
    evolutions: 0,
    abilities: 0,
    leaks: 0,
    kills: 0,
    bestCombo: 0,
    peakTowers: 0,
    earlyCalls: 0,
    trinity: false,
    discharges: 0,
    used: { overclock: 0, stasis: 0, lance: 0, aegis: 0 },
  };
}

export class Game {
  grid!: Grid;
  time = 0;
  playing = false;
  timeScale: 1 | 2 | 3 = 1;
  money = 0;
  lives = 0;
  maxLives = 0;
  score = 0;
  playerDied = false;
  finished = false;
  damageType: DamageType = 'antimatter';
  spawner: SpawnerState = this.newSpawner();
  enemies: Enemy[] = [];
  towers: Tower[] = [];
  bullets: Bullet[] = [];
  lasers: Laser[] = [];
  /** One route per spawner. */
  paths: Cell[][] = [];
  boosters: Record<BoosterKind, number> = { damage: 0, range: 0 };
  events: GameEvent[] = [];
  rules!: MissionRules;
  perks!: Perks;
  stats: GameStats = newStats();
  combo = { count: 0, until: 0 };
  overclockUntil = -1;
  aegisUntil = -1;
  /** Lance strikes on their way down. */
  strikes: { x: number; y: number; at: number }[] = [];

  private abilityReadyAt: Record<AbilityId, number> = { overclock: 0, stasis: 0, lance: 0, aegis: 0 };
  private nextId = 1;
  private mapData!: MapData;
  private setup: () => GameSetup = defaultSetup;

  constructor(private readonly random: () => number = Math.random) {}

  // ---------------------------------------------------------------- set-up

  /** `provider` tells what the player owns and what the mission asks; it is asked again at every restart. */
  loadMap(data: MapData, provider?: () => GameSetup): void {
    this.mapData = data;
    if (provider) this.setup = provider;
    const setup = this.setup();
    this.rules = setup.rules;
    this.perks = setup.perks;
    this.grid = new Grid(data);
    this.enemies = [];
    this.towers = [];
    this.bullets = [];
    this.lasers = [];
    this.strikes = [];
    const paths = this.computePaths();
    if (!paths) throw new Error('The map has no path from a spawner to the goal');
    this.paths = paths;
    this.lives = this.maxLives = setup.lives;
    this.playerDied = false;
    this.finished = false;
    this.playing = false;
    this.money = setup.money;
    this.score = 0;
    this.spawner = this.newSpawner();
    this.boosters = { ...setup.boosters };
    this.stats = newStats();
    this.combo = { count: 0, until: 0 };
    this.overclockUntil = this.aegisUntil = -1;
    this.abilityReadyAt = { overclock: 0, stasis: 0, lance: 0, aegis: 0 };
    this.emit({ type: 'mapLoaded' });
  }

  reloadMap(): void {
    this.loadMap(this.mapData);
  }

  /** The route of the first spawner. */
  get globalPath(): Cell[] {
    return this.paths[0];
  }

  private computePaths(): Cell[][] | null {
    const paths: Cell[][] = [];
    for (const start of this.grid.starts) {
      const path = this.grid.findPath(start, this.grid.goal);
      if (!path) return null;
      paths.push(path);
    }
    return paths;
  }

  private newSpawner(): SpawnerState {
    return {
      waiting: true,
      wave: 0,
      progress: 0,
      total: 0,
      nextSpawn: 0,
      baseLife: SPAWN.baseLife,
      queue: [],
      countdown: null,
      cleared: 0,
      spawned: 0,
    };
  }

  private emit(event: GameEvent): void {
    this.events.push(event);
  }

  private sound(key: SoundKey): void {
    this.emit({ type: 'sound', key });
  }

  drainEvents(): GameEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  // ------------------------------------------------------ time and waves

  get canStartWave(): boolean {
    const s = this.spawner;
    return s.waiting && !this.finished && (this.rules.endless || s.wave < this.rules.waves);
  }

  togglePlayPause(): void {
    if (this.finished) return;
    this.playing = !this.playing;
    // The big play button also launches the first wave.
    if (this.playing && this.spawner.wave === 0) this.startNextWave();
  }

  /** Money offered for calling the next wave before its countdown ends. */
  get earlyBonus(): number {
    const s = this.spawner;
    if (!this.canStartWave || s.countdown === null) return 0;
    return Math.floor(Math.floor(s.countdown) * (1 + s.wave) * this.perks.earlyBonus);
  }

  isMegaWave(wave: number): boolean {
    if (this.rules.endless) return wave % 5 === 0;
    return this.rules.megaWaves.includes(wave) || (this.rules.finalBoss && wave === this.rules.waves);
  }

  startNextWave(): void {
    if (!this.canStartWave) return;
    const s = this.spawner;
    const bonus = this.earlyBonus;
    if (bonus > 0) {
      this.money += bonus;
      this.score += bonus;
      this.stats.earlyCalls++;
      this.sound('Bonus');
    }
    s.wave++;
    s.nextSpawn = 0;
    s.progress = 0;
    s.queue = this.planWave(s.wave);
    s.total = s.queue.length;
    s.waiting = false;
    s.countdown = null;
    if (!this.playing) this.playing = true;
    this.emit({ type: 'waveStarted', wave: s.wave, bonus, boss: this.isMegaWave(s.wave) });
  }

  /** The enemies of a wave, in order of appearance. */
  private planWave(wave: number): SpawnSpec[] {
    const rules = this.rules;
    const kinds = (Object.keys(rules.kinds) as EnemyType[]).filter((k) => (rules.kinds[k] ?? Infinity) <= wave);
    if (kinds.length === 0) kinds.push('triangle');
    const totalWeight = kinds.reduce((sum, k) => sum + ENEMY_KINDS[k].weight, 0);
    const specs: SpawnSpec[] = [];
    const count = rules.waveSize.first + rules.waveSize.added * wave;
    for (let i = 0; i < count; i++) {
      let roll = this.random() * totalWeight;
      let type = kinds[0];
      for (const kind of kinds) {
        roll -= ENEMY_KINDS[kind].weight;
        if (roll < 0) {
          type = kind;
          break;
        }
      }
      const elite = wave >= SPAWN.eliteFromWave && type !== 'wisp' && this.random() < SPAWN.bossChance;
      specs.push({ type, elite, mega: false, final: false });
    }
    if (rules.finalBoss && wave === rules.waves && !rules.endless) {
      specs.push({ type: 'hexagon', elite: false, mega: false, final: true });
    } else if (this.isMegaWave(wave)) {
      specs.push({ type: 'hexagon', elite: false, mega: true, final: false });
    }
    return specs;
  }

  selectNextTimeScale(): void {
    this.timeScale = this.timeScale === 1 ? 2 : this.timeScale === 2 ? 3 : 1;
  }

  /** Advances the simulation by `seconds` of real time. Returns game time elapsed. */
  advance(seconds: number, carry: { value: number }, slowMotion = 1): number {
    if (!this.playing) return 0;
    carry.value += Math.min(seconds, 0.1) * this.timeScale * slowMotion;
    let elapsed = 0;
    while (carry.value >= STEP) {
      carry.value -= STEP;
      this.step(STEP);
      elapsed += STEP;
      if (!this.playing) break;
    }
    return elapsed;
  }

  step(dt: number): void {
    this.time += dt;
    this.updateSpawner(dt);
    this.updateEnemies(dt);
    if (this.finished) return;
    this.updateStrikes();
    this.updateTowers(dt);
    this.updateBullets(dt);
    this.updateLasers(dt);
    this.sweep();
  }

  // -------------------------------------------------------------- spawner

  /** Life of a plain enemy of the wave being spawned. */
  private waveLife(): number {
    return this.spawner.baseLife * SPAWN.hpMultiplier * this.rules.difficulty;
  }

  private updateSpawner(dt: number): void {
    const s = this.spawner;
    if (s.waiting) {
      if (s.countdown !== null && this.canStartWave) {
        s.countdown -= dt;
        if (s.countdown <= 0) {
          s.countdown = null;
          this.startNextWave();
        }
      }
      return;
    }
    if (s.nextSpawn >= this.time) return;
    const spec = s.queue.shift();
    if (spec) {
      s.progress++;
      s.nextSpawn = this.time + Math.max(0.6, SPAWN.everySeconds - SPAWN.fasterPerWave * (s.wave - 1));
      this.spawnEnemy(spec);
      if (s.queue.length === 0) s.baseLife *= SPAWN.hpMultiplier;
    } else {
      s.waiting = true;
      s.countdown = this.rules.endless || s.wave < this.rules.waves ? SPAWN.countdown : null;
    }
  }

  private spawnEnemy(spec: SpawnSpec): Enemy {
    const kind = ENEMY_KINDS[spec.type];
    const life = this.waveLife();
    let maxHp = life * kind.hp;
    let speed = ENEMY.speed * kind.speed;
    let scale = ENEMY.scale * kind.scale;
    if (spec.final) {
      maxHp = life * FINAL_BOSS.hpMultiplier;
      speed = FINAL_BOSS.speed;
      scale = FINAL_BOSS.scale;
    } else if (spec.mega) {
      maxHp = life * SPAWN.megaHpMultiplier;
      speed = ENEMY.speed / SPAWN.megaSpeedDivider;
      scale = ENEMY.scale * SPAWN.megaScaleMultiplier;
    } else if (spec.elite) {
      maxHp *= SPAWN.bossHpMultiplier;
      speed /= SPAWN.bossSpeedDivider;
      scale *= SPAWN.bossScaleMultiplier;
    }
    const big = spec.mega || spec.final;
    const lane = big ? 0 : this.spawner.spawned++ % this.grid.starts.length;
    const start = this.grid.starts[lane];
    const enemy = this.addEnemy(spec.type, maxHp, speed * this.rules.enemySpeed, scale, {
      boss: spec.elite,
      mega: spec.mega,
      final: spec.final,
      lane,
      x: this.grid.centerX(start),
      y: this.grid.centerY(start),
    });
    this.emit({ type: 'enemySpawned', enemy });
    return enemy;
  }

  private addEnemy(
    type: EnemyType,
    maxHp: number,
    speed: number,
    scale: number,
    extra: { x: number; y: number; lane: number; boss?: boolean; mega?: boolean; final?: boolean; shard?: boolean },
  ): Enemy {
    const shieldMax = type === 'circle' ? ENEMY.shieldRatio * maxHp : 0;
    const mega = extra.mega ?? false;
    const final = extra.final ?? false;
    const enemy: Enemy = {
      id: this.nextId++,
      type,
      boss: extra.boss ?? false,
      mega,
      final,
      shard: extra.shard ?? false,
      slowImmune: type === 'hexagon' || final,
      flying: type === 'wisp',
      livesCost: final ? 999 : mega ? SPAWN.megaLives : 1,
      born: this.time,
      lane: extra.lane,
      x: extra.x,
      y: extra.y,
      scale,
      hp: maxHp,
      maxHp,
      speed,
      travelled: 0,
      path: null,
      pathIndex: 0,
      angle: 0,
      slowUntil: -1,
      frozenUntil: -1,
      markedUntil: -1,
      invulnerableUntil: -1,
      guarded: false,
      speedUp: false,
      alive: true,
      healthBarShown: false,
      tiles: new Set(),
      flash: null,
      shieldMax,
      shield: shieldMax,
      shieldDestroyed: false,
      nextHeal: this.time + this.healDelay(),
      spin: -1,
      phase: 0,
      nextJam: this.time + FINAL_BOSS.jamEvery,
    };
    this.enemies.push(enemy);
    return enemy;
  }

  /** Puts one enemy of the current wave's strength on a spawner (tests and tools). */
  spawnNow(type: EnemyType, options: { elite?: boolean; mega?: boolean; final?: boolean } = {}): Enemy {
    return this.spawnEnemy({
      type,
      elite: options.elite ?? false,
      mega: options.mega ?? false,
      final: options.final ?? false,
    });
  }

  private healDelay(): number {
    return ENEMY.healMin + this.random() * (ENEMY.healMax - ENEMY.healMin);
  }

  // -------------------------------------------------------------- enemies

  enemyHalf(enemy: Enemy): number {
    return (ENEMY.box * enemy.scale) / 2;
  }

  private updateEnemies(dt: number): void {
    // Wardens shield the enemies around them (not themselves).
    const wardens = this.enemies.filter((e) => e.alive && e.type === 'pentagon');
    for (const enemy of this.enemies) {
      enemy.guarded = wardens.some(
        (w) => w !== enemy && Math.hypot(w.x - enemy.x, w.y - enemy.y) < WARDEN.radius * (w.boss ? 1.3 : 1),
      );
    }
    for (const enemy of [...this.enemies]) {
      if (!enemy.alive) continue;
      const frozen = this.time < enemy.frozenUntil;
      if (!frozen) this.moveEnemy(enemy, dt);
      if (this.finished) return;
      if (!enemy.alive) continue;
      if (!enemy.flying) this.touchTiles(enemy);
      if (frozen) continue;
      if (enemy.type === 'circle') this.rechargeShield(enemy, dt);
      if (enemy.type === 'square') this.updateHealer(enemy, dt);
      if (enemy.final) this.updateFinalBoss(enemy);
    }
  }

  private enemySpeed(enemy: Enemy): number {
    let speed = enemy.speed;
    if (this.time < enemy.slowUntil) speed *= this.perks.slow;
    if (enemy.speedUp) speed *= ENEMY.speedUpRatio;
    return speed;
  }

  private moveEnemy(enemy: Enemy, dt: number): void {
    const grid = this.grid;
    const amount = dt * this.enemySpeed(enemy);
    let tx: number;
    let ty: number;
    if (enemy.flying) {
      tx = grid.centerX(grid.goal);
      ty = grid.centerY(grid.goal);
      if (tx === enemy.x && ty === enemy.y) {
        this.reachGoal(enemy);
        return;
      }
      enemy.angle = (Math.atan2(ty - enemy.y, tx - enemy.x) * 180) / Math.PI;
    } else {
      const path = enemy.path ?? this.paths[enemy.lane];
      if (enemy.pathIndex >= path.length) enemy.pathIndex = path.length - 1;
      let target = path[enemy.pathIndex];
      if (grid.centerX(target) === enemy.x && grid.centerY(target) === enemy.y) {
        enemy.pathIndex++;
        if (enemy.pathIndex === path.length) {
          this.reachGoal(enemy);
          return;
        }
        target = path[enemy.pathIndex];
      }
      if (enemy.pathIndex > 0) {
        const from = path[enemy.pathIndex - 1];
        enemy.angle = (Math.atan2(target.y - from.y, target.x - from.x) * 180) / Math.PI;
      }
      tx = grid.centerX(target);
      ty = grid.centerY(target);
    }
    const dx = tx - enemy.x;
    const dy = ty - enemy.y;
    const distance = Math.hypot(dx, dy);
    if (distance <= amount || distance === 0) {
      enemy.x = tx;
      enemy.y = ty;
      enemy.travelled += distance;
    } else {
      enemy.x += (dx / distance) * amount;
      enemy.y += (dy / distance) * amount;
      enemy.travelled += amount;
    }
  }

  private reachGoal(enemy: Enemy): void {
    enemy.alive = false;
    if (this.time < this.aegisUntil && !enemy.final) {
      this.emit({ type: 'aegisBlock', x: enemy.x, y: enemy.y });
      this.sound('Pop');
      return;
    }
    this.sound('EnemyToBase');
    this.emit({ type: 'shake', duration: enemy.mega || enemy.final ? 0.8 : 0.4 });
    const lost = Math.min(this.lives, enemy.livesCost);
    this.lives -= lost;
    this.stats.leaks++;
    this.emit({ type: 'lifeLost', x: enemy.x, y: enemy.y, lives: this.lives });
    if (this.lives <= 0) {
      this.playerDied = true;
      this.finished = true;
      this.playing = false;
      this.emit({ type: 'gameOver' });
    }
  }

  private touchTiles(enemy: Enemy): void {
    const half = this.enemyHalf(enemy);
    const cx = Math.floor(enemy.x / CELL);
    const cy = Math.floor(enemy.y / CELL);
    const now = new Set<number>();
    for (let x = cx - 1; x <= cx + 1; x++) {
      for (let y = cy - 1; y <= cy + 1; y++) {
        const cell = this.grid.at(x, y);
        if (!cell) continue;
        if (
          boxesOverlap(
            enemy.x,
            enemy.y,
            half,
            half,
            this.grid.centerX(cell),
            this.grid.centerY(cell),
            TILE_TRIGGER_HALF,
            TILE_TRIGGER_HALF,
          )
        ) {
          now.add(cell.index);
          if (!enemy.tiles.has(cell.index)) this.emit({ type: 'tileEnter', cell: cell.index });
        }
      }
    }
    enemy.tiles = now;
  }

  private rechargeShield(enemy: Enemy, dt: number): void {
    if (enemy.shieldDestroyed || enemy.shield === enemy.shieldMax) return;
    const next = enemy.shield + (dt * enemy.shieldMax) / ENEMY.shieldRechargeTime;
    enemy.shield = Math.min(enemy.shieldMax, Math.max(0, next));
  }

  private updateHealer(enemy: Enemy, dt: number): void {
    if (this.time > enemy.nextHeal) {
      this.sound('SquareHealing');
      for (const other of this.enemies) {
        if (other.alive && !other.final && Math.hypot(other.x - enemy.x, other.y - enemy.y) < CELL * 1.5) {
          this.heal(other, (other.maxHp * ENEMY.healPercent) / 100);
        }
      }
      this.emit({ type: 'healed', x: enemy.x, y: enemy.y });
      enemy.spin = 0;
      enemy.nextHeal = this.time + this.healDelay();
    }
    if (enemy.spin >= 0) {
      enemy.spin += dt / ENEMY.healSpinTime;
      if (enemy.spin >= 1) enemy.spin = -1;
    }
  }

  /** Meridian silences the closest tower every few seconds. */
  private updateFinalBoss(boss: Enemy): void {
    if (this.time < boss.nextJam) return;
    boss.nextJam = this.time + FINAL_BOSS.jamEvery;
    let closest: Tower | null = null;
    let best = FINAL_BOSS.jamRange;
    for (const tower of this.towers) {
      if (this.time < tower.jammedUntil) continue;
      const distance = Math.hypot(tower.x - boss.x, tower.y - boss.y);
      if (distance < best) {
        best = distance;
        closest = tower;
      }
    }
    if (closest) {
      closest.jammedUntil = this.time + FINAL_BOSS.jamTime;
      closest.targets = [];
      closest.attacking = false;
      this.emit({ type: 'jammed', tower: closest });
    }
  }

  private heal(enemy: Enemy, hp: number): void {
    enemy.hp = Math.min(enemy.maxHp, Math.max(0, enemy.hp + hp));
    enemy.healthBarShown = true;
    this.onHealthChanged(enemy);
  }

  private onHealthChanged(enemy: Enemy): void {
    if (enemy.type === 'triangle') enemy.speedUp = enemy.hp / enemy.maxHp < ENEMY.speedUpThreshold;
  }

  damageEnemy(enemy: Enemy, damage: number, type: DamageType, slows = false): void {
    if (!enemy.alive || this.time < enemy.invulnerableUntil) return;
    if ((type === 'antimatter' || slows) && !enemy.slowImmune) enemy.slowUntil = this.time + ENEMY.slowTime;
    if (enemy.guarded) damage *= 1 - WARDEN.reduction;
    if (this.time < enemy.markedUntil) damage *= 1 + MARK.bonus;
    if (enemy.type === 'circle' && !enemy.shieldDestroyed) {
      const remaining = damage > enemy.shield ? damage - enemy.shield : 0;
      enemy.shield -= damage;
      if (enemy.shield <= 0) enemy.shieldDestroyed = true;
      damage = remaining;
    }
    enemy.hp -= damage;
    enemy.healthBarShown = true;
    this.onHealthChanged(enemy);
    if (enemy.hp <= 0) {
      this.kill(enemy);
    } else if (enemy.final && enemy.phase < FINAL_BOSS.phases.length && enemy.hp / enemy.maxHp <= FINAL_BOSS.phases[enemy.phase]) {
      this.bossPhase(enemy);
    }
  }

  /** At two thirds and one third of her life, Meridian sheds shards and quickens. */
  private bossPhase(boss: Enemy): void {
    boss.phase++;
    boss.invulnerableUntil = this.time + FINAL_BOSS.phaseInvulnerable;
    boss.speed *= FINAL_BOSS.phaseSpeedUp;
    for (let i = 0; i < FINAL_BOSS.phaseShards; i++) {
      const shard = this.addEnemy('diamond', this.waveLife() * 0.8, ENEMY.speed * (1.2 + 0.08 * i), ENEMY.scale * 0.75, {
        x: boss.x,
        y: boss.y,
        lane: boss.lane,
        shard: true,
      });
      shard.path = boss.path;
      shard.pathIndex = boss.pathIndex;
      shard.angle = boss.angle;
      shard.travelled = boss.travelled;
    }
    this.emit({ type: 'shake', duration: 0.6 });
    this.emit({ type: 'bossPhase', x: boss.x, y: boss.y, phase: boss.phase });
  }

  /** Bounty multiplier from the current streak of quick kills. */
  get comboMultiplier(): number {
    return 1 + Math.min(this.combo.count, COMBO.max) * COMBO.perKill;
  }

  private kill(enemy: Enemy): void {
    enemy.alive = false;
    this.stats.kills++;
    if (this.time > this.combo.until) this.combo.count = 0;
    this.combo.count++;
    this.combo.until = this.time + this.perks.comboWindow;
    this.stats.bestCombo = Math.max(this.stats.bestCombo, this.combo.count);
    if (COMBO.milestones.includes(this.combo.count)) this.emit({ type: 'combo', count: this.combo.count });

    // Harder missions do not pay more: the bounty ignores the difficulty.
    const base = Math.floor(Math.floor(enemy.maxHp / this.rules.difficulty) / 10);
    const bounty = Math.floor(base * this.rules.bounty * this.perks.bounty * this.comboMultiplier);
    this.money += bounty;
    this.score += bounty;
    const big = enemy.mega || enemy.final;
    this.sound(big || enemy.boss ? 'BigPop' : 'Pop');
    if (big) this.emit({ type: 'shake', duration: enemy.final ? 1.2 : 0.5 });
    this.emit({
      type: 'enemyDied',
      x: enemy.x,
      y: enemy.y,
      kind: enemy.type,
      scale: enemy.scale,
      bounty,
      mega: enemy.mega,
      final: enemy.final,
    });
    if (enemy.type === 'diamond' && !enemy.shard) {
      for (let i = 0; i < SHARD.count; i++) {
        const shard = this.addEnemy(
          'diamond',
          enemy.maxHp * SHARD.hp,
          enemy.speed * (SHARD.speed - 0.2 * i),
          enemy.scale * SHARD.scale,
          { x: enemy.x, y: enemy.y, lane: enemy.lane, shard: true },
        );
        shard.path = enemy.path;
        shard.pathIndex = enemy.pathIndex;
        shard.angle = enemy.angle;
        shard.travelled = enemy.travelled;
      }
    }
    if (enemy.final) {
      // Without her, the Red Shift falls apart.
      for (const other of this.enemies) {
        if (other.alive && other !== enemy) {
          other.alive = false;
          this.emit({ type: 'enemyDied', x: other.x, y: other.y, kind: other.type, scale: other.scale, bounty: 0, mega: false, final: false });
        }
      }
    }
  }

  private hitByProjectile(enemy: Enemy, damage: number, type: DamageType, slows: boolean): void {
    this.damageEnemy(enemy, damage, type, slows);
    enemy.flash = { color: damageTypeColor(type), start: this.time };
    this.emit({ type: 'hit', x: enemy.x, y: enemy.y, color: damageTypeColor(type) });
  }

  /** Called whenever the routes change. */
  private repathEnemies(): void {
    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.flying) continue;
      const cell = this.grid.atPos(enemy.x, enemy.y);
      if (!cell) continue;
      const lanePath = this.paths[enemy.lane];
      const index = lanePath.indexOf(cell);
      if (index >= 0) {
        enemy.path = null;
        enemy.pathIndex = lanePath.length > 1 ? index + 1 : index;
      } else {
        const own = this.grid.findPath(cell, this.grid.goal);
        // A walled-in enemy keeps heading for the lane's path, as it did.
        enemy.path = own;
        if (own) enemy.pathIndex = own.length === 1 ? 0 : 1;
      }
    }
  }

  // --------------------------------------------------------------- towers

  canAfford(type: TowerType): boolean {
    return this.money >= TOWER_COST[type];
  }

  /** The routes enemies would take if a tower stood on the cell, or null if it would wall them in. */
  previewPaths(cell: Cell | null): Cell[][] | null {
    if (!cell || cell.obstacle || this.grid.starts.includes(cell)) return null;
    cell.obstacle = true;
    const paths = this.computePaths();
    cell.obstacle = false;
    return paths;
  }

  previewPath(cell: Cell | null): Cell[] | null {
    return this.previewPaths(cell)?.[0] ?? null;
  }

  /** Whether a tower could be dropped on the cell (ignoring money). */
  canPlaceTower(cell: Cell | null): boolean {
    return this.previewPaths(cell) !== null;
  }

  placeTower(type: TowerType, cell: Cell | null): Tower | null {
    if (!this.canAfford(type) || this.finished) return null;
    const paths = this.previewPaths(cell);
    if (!cell || !paths) return null;
    cell.obstacle = true;
    this.paths = paths;
    const cost = TOWER_COST[type];
    this.money -= cost;
    this.emit({ type: 'moneySpent', amount: cost });
    const stats = TOWER_LEVELS[type][0];
    const tower: Tower = {
      id: this.nextId++,
      type,
      damageType: this.damageType,
      cell,
      x: this.grid.centerX(cell),
      y: this.grid.centerY(cell),
      level: 1,
      evolution: null,
      targeting: 'first',
      damage: stats.damage,
      cellRange: stats.cellRange,
      shootingRate: stats.shootingRate,
      upgradeCost: TOWER_UPGRADE_COST[type],
      towerCost: cost,
      targets: [],
      nextShot: 0,
      attacking: false,
      plasmaBoost: 0,
      slowLink: false,
      ionLinks: [],
      trinity: false,
      aim: 90,
      builtAt: this.time,
      upgradedAt: -10,
      charge: 0,
      holdStart: null,
      charging: false,
      lastShot: -10,
      jammedUntil: -1,
      heat: new Map(),
      nextPulse: 0,
    };
    cell.tower = tower;
    this.towers.push(tower);
    this.stats.built[type]++;
    this.stats.types[tower.damageType]++;
    this.stats.peakTowers = Math.max(this.stats.peakTowers, this.towers.length);
    this.repathEnemies();
    this.updateLinks();
    this.sound('Build');
    this.emit({ type: 'built', tower });
    this.emit({ type: 'towersChanged' });
    return tower;
  }

  canUpgrade(tower: Tower): boolean {
    return tower.level < MAX_TOWER_LEVEL && this.money >= Math.floor(tower.upgradeCost);
  }

  upgradeTower(tower: Tower): boolean {
    if (!this.canUpgrade(tower)) return false;
    const cost = Math.floor(tower.upgradeCost);
    this.money -= cost;
    this.emit({ type: 'moneySpent', amount: cost });
    tower.level++;
    const stats = TOWER_LEVELS[tower.type][tower.level - 1];
    tower.damage = stats.damage;
    tower.cellRange = stats.cellRange;
    tower.shootingRate = stats.shootingRate;
    tower.towerCost += tower.upgradeCost;
    tower.upgradeCost += tower.upgradeCost / 1.5;
    tower.upgradedAt = this.time;
    this.stats.upgrades++;
    this.updateLinks();
    this.sound('TowerUpgrade');
    this.emit({ type: 'upgraded', tower });
    this.emit({ type: 'towersChanged' });
    return true;
  }

  /** The two specialisations a level-4 tower can grow into. */
  evolutionsFor(tower: Tower): [Evolution, Evolution] {
    return EVOLUTIONS[tower.type];
  }

  canEvolve(tower: Tower): boolean {
    return tower.level === MAX_TOWER_LEVEL && tower.evolution === null && this.money >= EVOLVE_COST[tower.type];
  }

  evolveTower(tower: Tower, evolution: Evolution): boolean {
    if (!this.canEvolve(tower) || !EVOLUTIONS[tower.type].includes(evolution)) return false;
    const cost = EVOLVE_COST[tower.type];
    this.money -= cost;
    this.emit({ type: 'moneySpent', amount: cost });
    const base = TOWER_LEVELS[tower.type][MAX_TOWER_LEVEL - 1];
    const bend = EVOLUTION_STATS[evolution];
    tower.level = EVOLVE_LEVEL;
    tower.evolution = evolution;
    tower.damage = base.damage * 1.15 * bend.damage;
    tower.shootingRate = base.shootingRate * bend.rate;
    tower.cellRange = base.cellRange + bend.range;
    tower.towerCost += cost;
    tower.upgradedAt = this.time;
    if (evolution === 'sniper') tower.targeting = 'strong';
    this.stats.evolutions++;
    this.updateLinks();
    this.sound('TowerUpgrade');
    this.emit({ type: 'evolved', tower });
    this.emit({ type: 'towersChanged' });
    return true;
  }

  setTargeting(tower: Tower, mode: Targeting): void {
    tower.targeting = mode;
  }

  sellValue(tower: Tower): number {
    return Math.floor(tower.towerCost * this.perks.sellRatio);
  }

  sellTower(tower: Tower): void {
    const index = this.towers.indexOf(tower);
    if (index < 0) return;
    this.towers.splice(index, 1);
    this.money += this.sellValue(tower);
    this.stats.sold++;
    tower.cell.obstacle = false;
    tower.cell.tower = null;
    const paths = this.computePaths();
    if (paths) this.paths = paths;
    this.repathEnemies();
    this.updateLinks();
    this.sound('Sell');
    this.emit({
      type: 'sold',
      x: tower.x,
      y: tower.y,
      color: damageTypeColor(tower.damageType),
      amount: this.sellValue(tower),
    });
    this.emit({ type: 'towersChanged' });
  }

  /**
   * Towers that touch each other work together:
   * - a plasma neighbour raises damage,
   * - an antimatter neighbour makes every hit slow the enemy,
   * - an ion neighbour collects charge from the damage dealt,
   * - touching both other shapes gives the trinity bonus.
   */
  private updateLinks(): void {
    for (const tower of this.towers) {
      let boost = 0;
      tower.slowLink = false;
      tower.ionLinks = [];
      const shapes = new Set<TowerType>([tower.type]);
      for (const cell of this.grid.directNeighbours(tower.cell)) {
        const other = cell.tower;
        if (!other) continue;
        shapes.add(other.type);
        if (other.damageType === 'plasma') {
          boost += PLASMA_BOOST + (other.level - 1) * PLASMA_BOOST_PER_LEVEL + this.perks.plasmaLink;
        }
        if (other.damageType === 'antimatter') tower.slowLink = true;
        if (other.damageType === 'ion') tower.ionLinks.push(other);
      }
      tower.plasmaBoost = boost;
      tower.trinity = shapes.size === 3;
      if (tower.trinity) this.stats.trinity = true;
    }
  }

  /** Pairs of adjacent towers, each listed once, for drawing the links. */
  linkedPairs(): [Tower, Tower][] {
    const pairs: [Tower, Tower][] = [];
    for (const tower of this.towers) {
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
      ]) {
        const other = this.grid.at(tower.cell.x + dx, tower.cell.y + dy)?.tower;
        if (other) pairs.push([tower, other]);
      }
    }
    return pairs;
  }

  get trinityBonus(): number {
    return TRINITY_BONUS + this.perks.trinity;
  }

  /** Short descriptions of what the tower gets from its surroundings. */
  towerBonuses(tower: Tower): string[] {
    const out: string[] = [];
    if (tower.plasmaBoost > 0) out.push(`+${tower.plasmaBoost}% plasma link`);
    if (tower.trinity) out.push(`+${this.trinityBonus}% trinity`);
    if (tower.cell.tile === 'damageBooster') out.push(`+${DAMAGE_BOOSTER_BONUS}% tile`);
    if (tower.slowLink && tower.damageType !== 'antimatter') out.push('slows (antimatter link)');
    if (tower.ionLinks.length > 0) out.push('feeds ion link');
    if (tower.cell.tile === 'rangeBooster') out.push('+1 range tile');
    return out;
  }

  towerCellRange(tower: Tower): number {
    const tile = tower.cell.tile === 'rangeBooster' ? RANGE_BOOSTER_BONUS : 0;
    return (tower.cellRange + tile) * this.perks.range[tower.type] * this.rules.towerRange;
  }

  /** Damage per shot (per second for a square), with every multiplier. */
  towerDamage(tower: Tower): number {
    let percent = DAMAGE_TYPE_BONUS[tower.damageType] + tower.plasmaBoost;
    if (tower.cell.tile === 'damageBooster') percent += DAMAGE_BOOSTER_BONUS;
    if (tower.trinity) percent += this.trinityBonus;
    return tower.damage * (1 + percent / 100) * this.perks.damage[tower.type];
  }

  /** The figure shown when a tower is selected. */
  towerDps(tower: Tower): number {
    const damage = this.towerDamage(tower);
    return tower.type === 'square' ? damage : damage * tower.shootingRate;
  }

  towerDpsLabel(tower: Tower): string {
    if (tower.type !== 'triangle') return 'DPS';
    return tower.evolution === 'railgun' ? 'DPS' : tower.evolution === 'prism' ? 'DPS x6' : 'DPS x3';
  }

  private slows(tower: Tower): boolean {
    return tower.damageType === 'antimatter' || tower.slowLink;
  }

  maxCharge(tower: Tower): number {
    return this.towerDps(tower) * ION.timeForMaxCharge;
  }

  /** Radius drawn around a selected tower, in world units. */
  displayedRange(cellRange: number): number {
    return CELL * cellRange + CELL / 2;
  }

  private circleRadius(tower: Tower): number {
    return (CELL * this.towerCellRange(tower) + CELL / 2) * TOWER_SCALE;
  }

  private squareHalf(tower: Tower): number {
    return ((CELL * this.towerCellRange(tower) * 2 + CELL) * TOWER_SCALE) / 2;
  }

  get overclocked(): boolean {
    return this.time < this.overclockUntil;
  }

  private rateOf(tower: Tower): number {
    return tower.shootingRate * (this.overclocked ? OVERCLOCK_RATE : 1);
  }

  private updateTowers(dt: number): void {
    for (const tower of this.towers) {
      if (this.time < tower.jammedUntil) continue;
      if (tower.type === 'circle') this.updateCircle(tower);
      else if (tower.type === 'square') this.updateSquare(tower, dt);
      else this.updateTriangle(tower);
      this.updateHold(tower);
    }
  }

  private refreshTargets(tower: Tower, inRange: (enemy: Enemy) => boolean): void {
    tower.targets = tower.targets.filter((enemy) => enemy.alive && inRange(enemy));
    for (const enemy of this.enemies) {
      if (enemy.alive && inRange(enemy) && !tower.targets.includes(enemy)) tower.targets.push(enemy);
    }
  }

  /** The enemy a single-target tower shoots at, according to its targeting mode. */
  pickTarget(tower: Tower): Enemy | null {
    let best: Enemy | null = null;
    let bestValue = -Infinity;
    for (const enemy of tower.targets) {
      let value: number;
      switch (tower.targeting) {
        case 'first':
          value = enemy.travelled;
          break;
        case 'last':
          value = -enemy.travelled;
          break;
        case 'strong':
          value = enemy.hp;
          break;
        case 'weak':
          value = -enemy.hp;
          break;
      }
      if (value > bestValue) {
        bestValue = value;
        best = enemy;
      }
    }
    return best;
  }

  /** Damage dealt fills the tower's ion charge, and that of its ion neighbours. */
  private chargeIon(tower: Tower, damage: number): void {
    const gain = (damage / 4) * this.perks.ionCharge;
    if (tower.damageType === 'ion') {
      tower.charge = Math.min(tower.charge + gain, this.maxCharge(tower));
    }
    for (const other of tower.ionLinks) {
      other.charge = Math.min(other.charge + gain * ION_LINK_SHARE, this.maxCharge(other));
    }
  }

  private updateCircle(tower: Tower): void {
    const radius = this.circleRadius(tower);
    this.refreshTargets(tower, (enemy) =>
      circleOverlapsBox(tower.x, tower.y, radius, enemy.x, enemy.y, this.enemyHalf(enemy)),
    );
    if (tower.nextShot >= this.time) return;
    const target = this.pickTarget(tower);
    if (!target) return;
    const damage = this.towerDamage(tower);
    this.chargeIon(tower, damage);
    tower.lastShot = this.time;
    tower.aim = (Math.atan2(target.y - tower.y, target.x - tower.x) * 180) / Math.PI;
    this.bullets.push({
      x: tower.x,
      y: tower.y,
      target,
      speed: BULLET.speed * (tower.evolution === 'sniper' ? 2.4 : 1),
      damage,
      damageType: tower.damageType,
      slows: this.slows(tower),
      marks: tower.evolution === 'gatling',
      half: (BULLET.box * BULLET.scale) / 2,
      scale: BULLET.scale * (tower.evolution === 'sniper' ? 1.5 : tower.evolution === 'gatling' ? 0.75 : 1),
      color: neonPair(damageTypeColor(tower.damageType)).core,
      alive: true,
    });
    tower.nextShot = this.time + 1 / this.rateOf(tower);
    this.sound('CircleShoot');
  }

  private updateSquare(tower: Tower, dt: number): void {
    const half = this.squareHalf(tower);
    this.refreshTargets(tower, (enemy) => {
      if (enemy.flying) return false;
      const eh = this.enemyHalf(enemy);
      return boxesOverlap(tower.x, tower.y, half, half, enemy.x, enemy.y, eh, eh);
    });
    if (tower.targets.length === 0) {
      tower.attacking = false;
      tower.heat.clear();
      return;
    }
    if (!tower.attacking) {
      tower.attacking = true;
      this.sound('SquareAttackStart');
    }
    const perSecond = this.towerDamage(tower) * (this.overclocked ? OVERCLOCK_RATE : 1);
    const slows = this.slows(tower);
    const inferno = tower.evolution === 'inferno';
    if (inferno) {
      const present = new Set(tower.targets.map((e) => e.id));
      for (const id of tower.heat.keys()) if (!present.has(id)) tower.heat.delete(id);
    }
    for (const enemy of [...tower.targets]) {
      let damage = perSecond * dt;
      if (inferno) {
        // The longer an enemy stays in the fire, the more it burns.
        const heat = (tower.heat.get(enemy.id) ?? 0) + dt;
        tower.heat.set(enemy.id, heat);
        damage *= 1 + (INFERNO.ramp - 1) * Math.min(1, heat / INFERNO.time);
      }
      this.chargeIon(tower, damage);
      this.damageEnemy(enemy, damage, tower.damageType, slows);
    }
    if (tower.evolution === 'quake' && this.time >= tower.nextPulse) {
      tower.nextPulse = this.time + QUAKE.every / (this.overclocked ? OVERCLOCK_RATE : 1);
      const burst = this.towerDamage(tower) * QUAKE.burst;
      for (const enemy of [...tower.targets]) {
        if (!enemy.mega && !enemy.final) enemy.frozenUntil = Math.max(enemy.frozenUntil, this.time + QUAKE.stun);
        this.chargeIon(tower, burst);
        this.damageEnemy(enemy, burst, tower.damageType, slows);
      }
      this.emit({ type: 'quake', x: tower.x, y: tower.y, radius: half });
      this.emit({ type: 'shake', duration: 0.12 });
    }
  }

  private updateTriangle(tower: Tower): void {
    const radius = this.circleRadius(tower);
    this.refreshTargets(tower, (enemy) =>
      circleOverlapsBox(tower.x, tower.y, radius, enemy.x, enemy.y, this.enemyHalf(enemy)),
    );
    const target = this.pickTarget(tower);
    if (!target) return;
    tower.aim = (Math.atan2(target.y - tower.y, target.x - tower.x) * 180) / Math.PI;
    if (tower.nextShot >= this.time) return;
    const damage = this.towerDamage(tower);
    this.chargeIon(tower, damage);
    tower.lastShot = this.time;
    tower.nextShot = this.time + 1 / this.rateOf(tower);
    this.sound('TriangleShoot');
    const rail = tower.evolution === 'railgun';
    const shape = rail
      ? { speed: LASER.speed * 2, scaleX: LASER.scaleX * 3, scaleY: LASER.scaleY * 1.6 }
      : LASER;
    const beams = rail ? BEAMS.railgun : tower.evolution === 'prism' ? BEAMS.prism : BEAMS.normal;
    this.spawnLasers(tower, damage * LASER.damageMultiplier, tower.damageType, shape, false, beams);
  }

  private spawnLasers(
    tower: Tower,
    damage: number,
    damageType: DamageType,
    shape: { speed: number; scaleX: number; scaleY: number },
    ion: boolean,
    beams: number[],
  ): void {
    for (const offset of beams) {
      const angle = tower.aim + offset;
      const radians = (angle * Math.PI) / 180;
      const dx = Math.cos(radians);
      const dy = Math.sin(radians);
      this.lasers.push({
        x: tower.x + dx * LASER_MOUNT,
        y: tower.y + dy * LASER_MOUNT,
        dx,
        dy,
        angle,
        speed: shape.speed * TOWER_SCALE,
        length: LASER_BOX.length * shape.scaleX * TOWER_SCALE,
        width: LASER_BOX.width * shape.scaleY * TOWER_SCALE,
        damage,
        damageType,
        slows: !ion && this.slows(tower),
        color: damageTypeColor(tower.damageType),
        ion,
        inside: new Set(),
        alive: true,
      });
    }
  }

  // ----------------------------------------------------------- ion charge

  /** The player presses an ion tower: hold long enough and it discharges. */
  pressTower(tower: Tower): void {
    if (tower.damageType !== 'ion') return;
    tower.holdStart = this.time;
    tower.charging = false;
  }

  releaseTower(tower: Tower): void {
    tower.holdStart = null;
    tower.charging = false;
  }

  /** Releases the stored charge at once (inspector button). */
  discharge(tower: Tower): boolean {
    if (tower.damageType !== 'ion' || tower.charge <= 0 || !this.playing) return false;
    this.ionAttack(tower);
    return true;
  }

  /** 1 when the charging ring appears, shrinking towards 0. */
  chargingRing(tower: Tower): number {
    if (tower.holdStart === null || !tower.charging) return 0;
    return Math.exp(-(this.time - tower.holdStart - ION.longPressDelay) / ION.timeToShrink);
  }

  private updateHold(tower: Tower): void {
    if (tower.holdStart === null) return;
    const held = this.time - tower.holdStart;
    if (held <= ION.longPressDelay) return;
    if (!tower.charging) {
      tower.charging = true;
      this.sound('IonCharging');
    }
    if (held > ION.longPressDelay + ION.timeToShrink) {
      tower.holdStart = null;
      this.ionAttack(tower);
    }
  }

  private ionAttack(tower: Tower): void {
    // Every point of damage dealt adds a quarter of a quarter to the discharge.
    const base = tower.charge / 4;
    tower.charge = 0;
    this.stats.discharges++;
    this.emit({ type: 'ionBurst', x: tower.x, y: tower.y, shape: tower.type });
    if (tower.type === 'circle') {
      let closest: Enemy | null = null;
      let best = Infinity;
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const distance = Math.hypot(enemy.x - tower.x, enemy.y - tower.y);
        if (distance < best) {
          best = distance;
          closest = enemy;
        }
      }
      this.bullets.push({
        x: tower.x,
        y: tower.y,
        target: closest,
        speed: ION_BULLET.speed,
        damage: base * ION_BULLET.damageMultiplier,
        damageType: 'ion',
        slows: false,
        marks: false,
        half: (ION_BULLET.box * ION_BULLET.scale) / 2,
        scale: ION_BULLET.scale,
        color: neonPair(damageTypeColor(tower.damageType)).core,
        alive: true,
      });
      this.sound('CircleIonCharge');
    } else if (tower.type === 'square') {
      const reach = CELL * 1.5;
      const cells = this.grid.cells
        .filter((c) => Math.hypot(this.grid.centerX(c) - tower.x, this.grid.centerY(c) - tower.y) < reach)
        .map((c) => c.index);
      this.emit({ type: 'tilePulse', cells, color: damageTypeColor('ion'), alpha: 1, times: 4, duration: 0.25 });
      for (const enemy of [...this.enemies]) {
        if (enemy.alive && !enemy.flying && Math.hypot(enemy.x - tower.x, enemy.y - tower.y) < reach) {
          this.damageEnemy(enemy, base * ION_SQUARE_MULTIPLIER, 'ion');
        }
      }
      this.sound('IonChargeSquare');
    } else {
      this.spawnLasers(tower, base * ION_LASER.damageMultiplier, 'ion', ION_LASER, true, BEAMS.normal);
      this.sound('TriangleIonCharge');
    }
  }

  // ------------------------------------------------------------ abilities

  abilityCooldown(id: AbilityId): number {
    return ABILITIES[id].cooldown * this.perks.abilityCooldown;
  }

  /** Seconds before the ability can be used again (0 when ready). */
  abilityWait(id: AbilityId): number {
    return Math.max(0, this.abilityReadyAt[id] - this.time);
  }

  canUseAbility(id: AbilityId): boolean {
    return this.playing && !this.finished && this.rules.abilities.includes(id) && this.abilityWait(id) === 0;
  }

  /** `x`, `y`: where the lance strikes (world units); ignored by the other abilities. */
  useAbility(id: AbilityId, x = 0, y = 0): boolean {
    if (!this.canUseAbility(id)) return false;
    const duration = ABILITIES[id].duration * (id === 'lance' ? 1 : this.perks.abilityPower);
    this.abilityReadyAt[id] = this.time + this.abilityCooldown(id);
    this.stats.abilities++;
    this.stats.used[id]++;
    switch (id) {
      case 'overclock':
        this.overclockUntil = this.time + duration;
        break;
      case 'stasis':
        for (const enemy of this.enemies) {
          const share = enemy.mega || enemy.final ? 0.5 : 1;
          enemy.frozenUntil = Math.max(enemy.frozenUntil, this.time + duration * share);
        }
        break;
      case 'lance':
        this.strikes.push({ x, y, at: this.time + duration });
        break;
      case 'aegis':
        this.aegisUntil = this.time + duration;
        break;
    }
    this.emit({ type: 'ability', id, x, y });
    return true;
  }

  private updateStrikes(): void {
    for (const strike of this.strikes) {
      if (strike.at > this.time) continue;
      const damage = LANCE.damage * this.perks.abilityPower * this.waveLife();
      for (const enemy of [...this.enemies]) {
        if (enemy.alive && Math.hypot(enemy.x - strike.x, enemy.y - strike.y) < LANCE.radius + this.enemyHalf(enemy)) {
          this.damageEnemy(enemy, damage, 'ion');
        }
      }
      this.emit({ type: 'lanceImpact', x: strike.x, y: strike.y, radius: LANCE.radius });
      this.emit({ type: 'shake', duration: 0.45 });
    }
    this.strikes = this.strikes.filter((strike) => strike.at > this.time);
  }

  // ---------------------------------------------------------- projectiles

  private updateBullets(dt: number): void {
    for (const bullet of this.bullets) {
      const target = bullet.target;
      if (!target || !target.alive) {
        bullet.alive = false;
        continue;
      }
      const dx = target.x - bullet.x;
      const dy = target.y - bullet.y;
      const distance = Math.hypot(dx, dy);
      const amount = dt * bullet.speed;
      if (distance <= amount) {
        bullet.x = target.x;
        bullet.y = target.y;
      } else {
        bullet.x += (dx / distance) * amount;
        bullet.y += (dy / distance) * amount;
      }
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const eh = this.enemyHalf(enemy);
        if (boxesOverlap(bullet.x, bullet.y, bullet.half, bullet.half, enemy.x, enemy.y, eh, eh)) {
          if (bullet.marks) enemy.markedUntil = this.time + MARK.time;
          this.hitByProjectile(enemy, bullet.damage, bullet.damageType, bullet.slows);
          bullet.alive = false;
          break;
        }
      }
    }
  }

  private updateLasers(dt: number): void {
    const maxX = this.grid.width * CELL + 2;
    const maxY = this.grid.height * CELL + 2;
    for (const laser of this.lasers) {
      laser.x += laser.dx * laser.speed * dt;
      laser.y += laser.dy * laser.speed * dt;
      if (laser.x < -2 || laser.y < -2 || laser.x > maxX || laser.y > maxY) {
        laser.alive = false;
        continue;
      }
      const inside = new Set<number>();
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        if (
          beamOverlapsBox(
            laser.x,
            laser.y,
            laser.dx,
            laser.dy,
            laser.length,
            laser.width,
            enemy.x,
            enemy.y,
            this.enemyHalf(enemy),
          )
        ) {
          inside.add(enemy.id);
          // Lasers go through enemies and hurt each of them once.
          if (!laser.inside.has(enemy.id)) this.hitByProjectile(enemy, laser.damage, laser.damageType, laser.slows);
        }
      }
      laser.inside = inside;
    }
  }

  // --------------------------------------------------------------- upkeep

  private sweep(): void {
    this.enemies = this.enemies.filter((enemy) => enemy.alive);
    this.bullets = this.bullets.filter((bullet) => bullet.alive);
    this.lasers = this.lasers.filter((laser) => laser.alive);
    const s = this.spawner;
    const waveOver = s.wave > 0 && s.queue.length === 0 && s.progress === s.total && this.enemies.length === 0;
    if (!waveOver || s.cleared === s.wave) return;
    s.cleared = s.wave;
    this.emit({ type: 'waveCleared', wave: s.wave });
    if (!this.rules.endless && s.wave === this.rules.waves && !this.finished) {
      this.finished = true;
      this.playing = false;
      this.score += this.lives * 50;
      this.emit({ type: 'win' });
    }
  }

  // -------------------------------------------------------- booster tiles

  canPlaceBooster(kind: BoosterKind, cell: Cell | null): boolean {
    return this.boosters[kind] > 0 && cell !== null && cell.tile === 'normal';
  }

  placeBooster(kind: BoosterKind, cell: Cell | null): boolean {
    if (!cell || !this.canPlaceBooster(kind, cell)) return false;
    cell.tile = kind === 'damage' ? 'damageBooster' : 'rangeBooster';
    this.boosters[kind]--;
    this.emit({ type: 'tilesChanged' });
    return true;
  }
}
