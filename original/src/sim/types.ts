// Shared simulation types. The simulation works in the original Unity world
// units: one cell is 0.4 units wide and the Y axis points up.

export const CELL = 0.4;

export type DamageType = 'plasma' | 'antimatter' | 'ion';
export type TowerType = 'circle' | 'square' | 'triangle';
export type EnemyType = 'circle' | 'square' | 'triangle';
export type TileType = 'normal' | 'obstacle' | 'damageBooster' | 'rangeBooster';
export type BoosterKind = 'damage' | 'range';

export type SoundKey =
  | 'ButtonClick'
  | 'CircleIonCharge'
  | 'CircleShoot'
  | 'EnemyToBase'
  | 'IonChargeSquare'
  | 'IonCharging'
  | 'SquareAttackStart'
  | 'SquareHealing'
  | 'TowerUpgrade'
  | 'TriangleIonCharge'
  | 'TriangleShoot';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface Cell {
  x: number;
  y: number;
  index: number;
  obstacle: boolean;
  tile: TileType;
  tower: Tower | null;
  // A* scratch values
  g: number;
  h: number;
  parent: Cell | null;
}

export interface Enemy {
  id: number;
  type: EnemyType;
  boss: boolean;
  x: number;
  y: number;
  /** Unity localScale (0.3, or 0.39 for a boss). */
  scale: number;
  hp: number;
  maxHp: number;
  speed: number;
  /** Own path when the enemy is off the global path, otherwise null. */
  path: Cell[] | null;
  pathIndex: number;
  /** Heading in degrees, counter-clockwise from +X. */
  angle: number;
  slowUntil: number;
  speedUp: boolean;
  alive: boolean;
  healthBarShown: boolean;
  /** Tiles whose trigger box currently contains the enemy. */
  tiles: Set<number>;
  flash: { color: Rgb; start: number } | null;
  // circle: ion shield
  shieldMax: number;
  shield: number;
  shieldDestroyed: boolean;
  // square: healer
  nextHeal: number;
  /** Healing spin progress in [0, 1], or -1 when idle. */
  spin: number;
}

export interface Tower {
  id: number;
  type: TowerType;
  damageType: DamageType;
  cell: Cell;
  x: number;
  y: number;
  level: number;
  /** Base damage for the level, before multipliers. */
  damage: number;
  /** Base range in cells for the level, before the range booster. */
  cellRange: number;
  shootingRate: number;
  upgradeCost: number;
  towerCost: number;
  /** Enemies inside the range, oldest first. */
  targets: Enemy[];
  nextShot: number;
  attacking: boolean;
  /** Sum of the boosts given by adjacent plasma towers, in percent. */
  plasmaBoost: number;
  /** Ion charge level (only used by ion towers). */
  charge: number;
  /** Simulation time at which the player started pressing the tower. */
  holdStart: number | null;
  /** True once the press lasted long enough to start an ion charge. */
  charging: boolean;
  /** Per trigger zone, ids of the enemies currently inside (triangle). */
  zones: Set<number>[];
  /** Simulation time of the last shot, for the recoil animation. */
  lastShot: number;
}

export interface Bullet {
  x: number;
  y: number;
  target: Enemy | null;
  speed: number;
  damage: number;
  damageType: DamageType;
  /** Half size of the collision box. */
  half: number;
  /** Unity localScale of the sprite. */
  scale: number;
  color: Rgb;
  alive: boolean;
}

export interface Laser {
  /** Tail of the beam; the collision box extends `length` forward. */
  x: number;
  y: number;
  dx: number;
  dy: number;
  angle: number;
  speed: number;
  length: number;
  width: number;
  damage: number;
  damageType: DamageType;
  color: Rgb;
  ion: boolean;
  /** Ids of the enemies currently overlapping the beam. */
  inside: Set<number>;
  alive: boolean;
}

export type GameEvent =
  | { type: 'sound'; key: SoundKey }
  | { type: 'tileEnter'; cell: number }
  | { type: 'tilePulse'; cells: number[]; color: Rgb; alpha: number; times: number; duration: number }
  | { type: 'tileStopPulse'; cell: number }
  | { type: 'tilesChanged' }
  | { type: 'shake'; duration: number }
  | { type: 'moneySpent'; amount: number }
  | { type: 'towersChanged' }
  | { type: 'win' }
  | { type: 'gameOver' }
  | { type: 'mapLoaded' };
