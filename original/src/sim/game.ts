import { damageTypeColor, neonPair } from './color';
import { beamOverlapsBox, boxesOverlap, circleOverlapsBox } from './geom';
import { Grid, type MapData } from './grid';
import {
  CELL,
  type BoosterKind,
  type Bullet,
  type Cell,
  type DamageType,
  type Enemy,
  type EnemyType,
  type GameEvent,
  type Laser,
  type SoundKey,
  type Tower,
  type TowerType,
} from './types';
import {
  BASE_LIVES,
  BASE_MONEY,
  BULLET,
  DAMAGE_BOOSTER_BONUS,
  DAMAGE_TYPE_BONUS,
  ENEMY,
  ION,
  ION_BULLET,
  ION_LASER,
  ION_SQUARE_MULTIPLIER,
  LASER,
  LASER_BOX,
  MAX_TOWER_LEVEL,
  PLASMA_BOOST,
  PLASMA_BOOST_PER_LEVEL,
  RANGE_BOOSTER_BONUS,
  SPAWN,
  TOWER_COST,
  TOWER_LEVELS,
  TOWER_SCALE,
  TOWER_UPGRADE_COST,
} from './values';

/** Fixed simulation step, in seconds of game time. */
export const STEP = 1 / 60;

/** Half side of the trigger box that lights a tile up when an enemy walks in. */
const TILE_TRIGGER_HALF = (1.2 * 0.1954) / 2;

/** Triangle towers fire when an enemy enters one of these three small boxes. */
const TRIANGLE_ZONES = [
  { x: 0, y: 0.4 },
  { x: -0.4, y: -0.4 },
  { x: 0.4, y: -0.4 },
].map((p) => ({ x: p.x * TOWER_SCALE, y: p.y * TOWER_SCALE }));
const TRIANGLE_ZONE_HALF = { x: (0.1 * TOWER_SCALE) / 2, y: (0.2 * TOWER_SCALE) / 2 };

/** Where the three lasers start (relative to the tower) and where they go. */
const LASER_MOUNTS = [
  { x: 0, y: 0.2, angle: 90 },
  { x: -0.2, y: -0.2, angle: -135 },
  { x: 0.2, y: -0.2, angle: -45 },
].map((m) => ({ x: m.x * TOWER_SCALE, y: m.y * TOWER_SCALE, angle: m.angle }));

export interface SpawnerState {
  waiting: boolean;
  wave: number;
  progress: number;
  total: number;
  nextSpawn: number;
  baseLife: number;
}

export class Game {
  grid!: Grid;
  time = 0;
  playing = false;
  timeScale: 1 | 2 | 3 = 1;
  money = BASE_MONEY;
  lives = BASE_LIVES;
  playerDied = false;
  finished = false;
  damageType: DamageType = 'antimatter';
  spawner: SpawnerState = this.newSpawner();
  enemies: Enemy[] = [];
  towers: Tower[] = [];
  bullets: Bullet[] = [];
  lasers: Laser[] = [];
  globalPath: Cell[] = [];
  boosters: Record<BoosterKind, number> = { damage: 0, range: 0 };
  events: GameEvent[] = [];

  private nextId = 1;
  private mapData!: MapData;
  private boosterStock: () => Record<BoosterKind, number> = () => ({ damage: 0, range: 0 });

  constructor(private readonly random: () => number = Math.random) {}

  // ---------------------------------------------------------------- set-up

  /** `boosterStock` tells how many booster tiles the player owns. */
  loadMap(data: MapData, boosterStock?: () => Record<BoosterKind, number>): void {
    this.mapData = data;
    if (boosterStock) this.boosterStock = boosterStock;
    this.grid = new Grid(data);
    this.enemies = [];
    this.towers = [];
    this.bullets = [];
    this.lasers = [];
    const path = this.grid.findPath(this.grid.start, this.grid.goal);
    if (!path) throw new Error('The map has no path from the spawner to the goal');
    this.globalPath = path;
    this.lives = BASE_LIVES;
    this.playerDied = false;
    this.finished = false;
    this.money = BASE_MONEY;
    this.spawner = this.newSpawner();
    this.boosters = { ...this.boosterStock() };
    this.emit({ type: 'mapLoaded' });
  }

  reloadMap(): void {
    this.loadMap(this.mapData);
  }

  private newSpawner(): SpawnerState {
    return {
      waiting: true,
      wave: 0,
      progress: 0,
      total: SPAWN.firstWaveSize,
      nextSpawn: 0,
      baseLife: SPAWN.baseLife,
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
    return this.spawner.waiting && !this.playerDied && this.spawner.wave < SPAWN.waves;
  }

  togglePlayPause(): void {
    this.playing = !this.playing;
    // Like the original, resuming also launches the next wave when one is due.
    if (this.playing) this.startNextWave();
  }

  startNextWave(): void {
    if (!this.canStartWave) return;
    const s = this.spawner;
    s.wave++;
    s.nextSpawn = 0;
    s.progress = 0;
    s.total += SPAWN.addedPerWave;
    s.waiting = false;
    if (!this.playing) this.playing = true;
  }

  selectNextTimeScale(): void {
    this.timeScale = this.timeScale === 1 ? 2 : this.timeScale === 2 ? 3 : 1;
  }

  /** Advances the simulation by `seconds` of real time. Returns game time elapsed. */
  advance(seconds: number, carry: { value: number }): number {
    if (!this.playing) return 0;
    carry.value += Math.min(seconds, 0.1) * this.timeScale;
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
    this.updateSpawner();
    this.updateEnemies(dt);
    this.updateTowers(dt);
    this.updateBullets(dt);
    this.updateLasers(dt);
    this.sweep();
  }

  // -------------------------------------------------------------- spawner

  private updateSpawner(): void {
    const s = this.spawner;
    if (s.waiting || s.nextSpawn >= this.time) return;
    if (s.progress < s.total) {
      s.progress++;
      s.nextSpawn = this.time + SPAWN.everySeconds;
      this.spawnEnemy();
    } else {
      s.waiting = true;
    }
  }

  private spawnEnemy(): void {
    const s = this.spawner;
    const roll = this.random();
    const type: EnemyType = roll < 0.33 ? 'circle' : roll < 0.66 ? 'square' : 'triangle';
    let maxHp = s.baseLife * SPAWN.hpMultiplier;
    let speed = ENEMY.speed;
    let scale = ENEMY.scale;
    const boss = this.random() < SPAWN.bossChance;
    if (boss) {
      maxHp *= SPAWN.bossHpMultiplier;
      speed /= SPAWN.bossSpeedDivider;
      scale *= SPAWN.bossScaleMultiplier;
    }
    const shieldMax = type === 'circle' ? ENEMY.shieldRatio * maxHp : 0;
    this.enemies.push({
      id: this.nextId++,
      type,
      boss,
      x: this.grid.centerX(this.grid.start),
      y: this.grid.centerY(this.grid.start),
      scale,
      hp: maxHp,
      maxHp,
      speed,
      path: null,
      pathIndex: 0,
      angle: 0,
      slowUntil: -1,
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
    });
    if (s.progress === s.total) s.baseLife *= SPAWN.hpMultiplier;
  }

  private healDelay(): number {
    return ENEMY.healMin + this.random() * (ENEMY.healMax - ENEMY.healMin);
  }

  // -------------------------------------------------------------- enemies

  enemyHalf(enemy: Enemy): number {
    return (ENEMY.box * enemy.scale) / 2;
  }

  private updateEnemies(dt: number): void {
    // Iterate over a copy: a game over reloads the map and empties the list.
    for (const enemy of [...this.enemies]) {
      if (!enemy.alive) continue;
      this.moveEnemy(enemy, dt);
      if (this.enemies.length === 0) return;
      if (!enemy.alive) continue;
      this.touchTiles(enemy);
      if (enemy.type === 'circle') this.rechargeShield(enemy, dt);
      if (enemy.type === 'square') this.updateHealer(enemy, dt);
    }
  }

  private moveEnemy(enemy: Enemy, dt: number): void {
    const grid = this.grid;
    const path = enemy.path ?? this.globalPath;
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
    let amount = dt * enemy.speed;
    if (this.time < enemy.slowUntil) amount *= ENEMY.slowRatio;
    if (enemy.speedUp) amount *= ENEMY.speedUpRatio;
    const dx = grid.centerX(target) - enemy.x;
    const dy = grid.centerY(target) - enemy.y;
    const distance = Math.hypot(dx, dy);
    if (distance <= amount || distance === 0) {
      enemy.x = grid.centerX(target);
      enemy.y = grid.centerY(target);
    } else {
      enemy.x += (dx / distance) * amount;
      enemy.y += (dy / distance) * amount;
    }
  }

  private reachGoal(enemy: Enemy): void {
    enemy.alive = false;
    this.sound('EnemyToBase');
    this.emit({ type: 'shake', duration: 0.4 });
    this.lives--;
    if (this.lives <= 0) {
      this.playerDied = true;
      this.emit({ type: 'gameOver' });
      this.reloadMap();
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
        if (other.alive && Math.hypot(other.x - enemy.x, other.y - enemy.y) < CELL * 1.5) {
          this.heal(other, (other.maxHp * ENEMY.healPercent) / 100);
        }
      }
      enemy.spin = 0;
      enemy.nextHeal = this.time + this.healDelay();
    }
    if (enemy.spin >= 0) {
      enemy.spin += dt / ENEMY.healSpinTime;
      if (enemy.spin >= 1) enemy.spin = -1;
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

  damageEnemy(enemy: Enemy, damage: number, type: DamageType): void {
    if (!enemy.alive) return;
    if (type === 'antimatter') enemy.slowUntil = this.time + ENEMY.slowTime;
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
      enemy.alive = false;
      this.money += Math.floor(Math.floor(enemy.maxHp) / 10);
    }
  }

  private hitByProjectile(enemy: Enemy, damage: number, type: DamageType): void {
    this.damageEnemy(enemy, damage, type);
    enemy.flash = { color: damageTypeColor(type), start: this.time };
  }

  /** Called whenever the global path changes. */
  private repathEnemies(): void {
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const cell = this.grid.atPos(enemy.x, enemy.y);
      if (!cell) continue;
      const index = this.globalPath.indexOf(cell);
      if (index >= 0) {
        enemy.path = null;
        enemy.pathIndex = this.globalPath.length > 1 ? index + 1 : index;
      } else {
        const own = this.grid.findPath(cell, this.grid.goal);
        // A walled-in enemy keeps heading for the global path, as it did.
        enemy.path = own;
        if (own) enemy.pathIndex = own.length === 1 ? 0 : 1;
      }
    }
  }

  // --------------------------------------------------------------- towers

  canAfford(type: TowerType): boolean {
    return this.money >= TOWER_COST[type];
  }

  /** Whether a tower could be dropped on the cell (ignoring money). */
  canPlaceTower(cell: Cell | null): boolean {
    if (!cell || cell.obstacle || cell === this.grid.start) return false;
    cell.obstacle = true;
    const path = this.grid.findPath(this.grid.start, this.grid.goal);
    cell.obstacle = false;
    return path !== null;
  }

  placeTower(type: TowerType, cell: Cell | null): Tower | null {
    if (!this.canAfford(type)) return null;
    if (!cell || cell.obstacle || cell === this.grid.start) return null;
    cell.obstacle = true;
    const path = this.grid.findPath(this.grid.start, this.grid.goal);
    if (!path) {
      cell.obstacle = false;
      return null;
    }
    this.globalPath = path;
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
      damage: stats.damage,
      cellRange: stats.cellRange,
      shootingRate: stats.shootingRate,
      upgradeCost: TOWER_UPGRADE_COST[type],
      towerCost: cost,
      targets: [],
      nextShot: 0,
      attacking: false,
      plasmaBoost: 0,
      charge: 0,
      holdStart: null,
      charging: false,
      zones: [new Set(), new Set(), new Set()],
      lastShot: -10,
    };
    cell.tower = tower;
    this.towers.push(tower);
    this.repathEnemies();
    this.updatePlasmaBoosts();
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
    this.updatePlasmaBoosts();
    this.sound('TowerUpgrade');
    this.emit({ type: 'towersChanged' });
    return true;
  }

  sellValue(tower: Tower): number {
    return Math.floor(tower.towerCost / 2);
  }

  sellTower(tower: Tower): void {
    const index = this.towers.indexOf(tower);
    if (index < 0) return;
    this.towers.splice(index, 1);
    this.money += this.sellValue(tower);
    tower.cell.obstacle = false;
    tower.cell.tower = null;
    const path = this.grid.findPath(this.grid.start, this.grid.goal);
    if (path) this.globalPath = path;
    this.repathEnemies();
    this.updatePlasmaBoosts();
    this.emit({ type: 'towersChanged' });
  }

  /** Plasma towers boost the towers directly next to them. */
  private updatePlasmaBoosts(): void {
    for (const tower of this.towers) {
      let boost = 0;
      for (const cell of this.grid.directNeighbours(tower.cell)) {
        const other = cell.tower;
        if (other && other.damageType === 'plasma') {
          boost += PLASMA_BOOST + (other.level - 1) * PLASMA_BOOST_PER_LEVEL;
        }
      }
      tower.plasmaBoost = boost;
    }
  }

  towerCellRange(tower: Tower): number {
    return tower.cellRange + (tower.cell.tile === 'rangeBooster' ? RANGE_BOOSTER_BONUS : 0);
  }

  /** Damage per shot (per second for a square), with every multiplier. */
  towerDamage(tower: Tower): number {
    let percent = DAMAGE_TYPE_BONUS[tower.damageType] + tower.plasmaBoost;
    if (tower.cell.tile === 'damageBooster') percent += DAMAGE_BOOSTER_BONUS;
    return tower.damage * (1 + percent / 100);
  }

  /** The figure shown when a tower is selected. */
  towerDps(tower: Tower): number {
    const damage = this.towerDamage(tower);
    return tower.type === 'circle' ? damage * tower.shootingRate : damage;
  }

  towerDpsLabel(tower: Tower): string {
    return tower.type === 'triangle' ? 'Damage' : 'DPS';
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

  private updateTowers(dt: number): void {
    for (const tower of this.towers) {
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

  private chargeIon(tower: Tower, damage: number): void {
    if (tower.damageType !== 'ion') return;
    tower.charge = Math.min(tower.charge + damage / 4, this.maxCharge(tower));
  }

  private updateCircle(tower: Tower): void {
    const radius = this.circleRadius(tower);
    this.refreshTargets(tower, (enemy) =>
      circleOverlapsBox(tower.x, tower.y, radius, enemy.x, enemy.y, this.enemyHalf(enemy)),
    );
    if (tower.nextShot >= this.time || tower.targets.length === 0) return;
    const damage = this.towerDamage(tower);
    this.chargeIon(tower, damage);
    tower.lastShot = this.time;
    this.bullets.push({
      x: tower.x,
      y: tower.y,
      target: tower.targets[0],
      speed: BULLET.speed,
      damage,
      damageType: tower.damageType,
      half: (BULLET.box * BULLET.scale) / 2,
      scale: BULLET.scale,
      color: neonPair(damageTypeColor(tower.damageType)).core,
      alive: true,
    });
    tower.nextShot = this.time + 1 / tower.shootingRate;
    this.sound('CircleShoot');
  }

  private updateSquare(tower: Tower, dt: number): void {
    const half = this.squareHalf(tower);
    this.refreshTargets(tower, (enemy) => {
      const eh = this.enemyHalf(enemy);
      return boxesOverlap(tower.x, tower.y, half, half, enemy.x, enemy.y, eh, eh);
    });
    if (tower.targets.length === 0) {
      tower.attacking = false;
      return;
    }
    if (!tower.attacking) {
      tower.attacking = true;
      this.sound('SquareAttackStart');
    }
    const damage = this.towerDamage(tower) * dt;
    for (const enemy of tower.targets) {
      this.chargeIon(tower, damage);
      this.damageEnemy(enemy, damage, tower.damageType);
    }
  }

  private updateTriangle(tower: Tower): void {
    for (let i = 0; i < TRIANGLE_ZONES.length; i++) {
      const zone = TRIANGLE_ZONES[i];
      const inside = new Set<number>();
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const eh = this.enemyHalf(enemy);
        if (
          boxesOverlap(
            tower.x + zone.x,
            tower.y + zone.y,
            TRIANGLE_ZONE_HALF.x,
            TRIANGLE_ZONE_HALF.y,
            enemy.x,
            enemy.y,
            eh,
            eh,
          )
        ) {
          inside.add(enemy.id);
          if (!tower.zones[i].has(enemy.id)) this.fireLasers(tower);
        }
      }
      tower.zones[i] = inside;
    }
  }

  private fireLasers(tower: Tower): void {
    const damage = this.towerDamage(tower);
    this.chargeIon(tower, damage);
    tower.lastShot = this.time;
    this.sound('TriangleShoot');
    this.spawnLasers(tower, damage * LASER.damageMultiplier, tower.damageType, LASER, false);
  }

  private spawnLasers(
    tower: Tower,
    damage: number,
    damageType: DamageType,
    shape: { speed: number; scaleX: number; scaleY: number },
    ion: boolean,
  ): void {
    for (const mount of LASER_MOUNTS) {
      const radians = (mount.angle * Math.PI) / 180;
      this.lasers.push({
        x: tower.x + mount.x,
        y: tower.y + mount.y,
        dx: Math.cos(radians),
        dy: Math.sin(radians),
        angle: mount.angle,
        speed: shape.speed * TOWER_SCALE,
        length: LASER_BOX.length * shape.scaleX * TOWER_SCALE,
        width: LASER_BOX.width * shape.scaleY * TOWER_SCALE,
        damage,
        damageType,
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
      for (const enemy of this.enemies) {
        if (enemy.alive && Math.hypot(enemy.x - tower.x, enemy.y - tower.y) < reach) {
          this.damageEnemy(enemy, base * ION_SQUARE_MULTIPLIER, 'ion');
        }
      }
      this.sound('IonChargeSquare');
    } else {
      this.spawnLasers(tower, base * ION_LASER.damageMultiplier, 'ion', ION_LASER, true);
      this.sound('TriangleIonCharge');
    }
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
          this.hitByProjectile(enemy, bullet.damage, bullet.damageType);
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
          if (!laser.inside.has(enemy.id)) this.hitByProjectile(enemy, laser.damage, laser.damageType);
        }
      }
      laser.inside = inside;
    }
  }

  // --------------------------------------------------------------- upkeep

  private sweep(): void {
    const before = this.enemies.length;
    this.enemies = this.enemies.filter((enemy) => enemy.alive);
    this.bullets = this.bullets.filter((bullet) => bullet.alive);
    this.lasers = this.lasers.filter((laser) => laser.alive);
    const s = this.spawner;
    if (
      before > 0 &&
      this.enemies.length === 0 &&
      !this.finished &&
      !this.playerDied &&
      s.wave === SPAWN.waves &&
      s.progress === s.total
    ) {
      this.finished = true;
      this.playing = false;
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
