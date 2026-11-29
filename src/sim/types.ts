// Shared simulation types. The simulation works in the original Unity world
// units: one cell is 0.4 units wide and the Y axis points up.

export const CELL = 0.4;

export type DamageType = 'plasma' | 'antimatter' | 'ion';
export type TowerType = 'circle' | 'square' | 'triangle';
export type EnemyType = 'circle' | 'square' | 'triangle' | 'diamond' | 'hexagon' | 'pentagon' | 'wisp';
export type TileType = 'normal' | 'obstacle' | 'damageBooster' | 'rangeBooster';
export type BoosterKind = 'damage' | 'range';
export type AbilityId = 'overclock' | 'stasis' | 'lance' | 'aegis';
export type Evolution = 'sniper' | 'gatling' | 'inferno' | 'quake' | 'prism' | 'railgun';
export type Targeting = 'first' | 'last' | 'strong' | 'weak';

export const TOWER_TYPES: TowerType[] = ['circle', 'square', 'triangle'];
export const DAMAGE_TYPES: DamageType[] = ['antimatter', 'plasma', 'ion'];
export const TARGETING_MODES: Targeting[] = ['first', 'last', 'strong', 'weak'];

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
  | 'TriangleShoot'
  // Synthesised, no file behind them
  | 'Pop'
  | 'BigPop'
  | 'Build'
  | 'Sell'
  | 'Bonus';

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
  /** Elite: tougher, slower, bigger version met at random. */
  boss: boolean;
  /** The giant that closes a boss wave. */
  mega: boolean;
  /** Meridian herself, at the end of the campaign. */
  final: boolean;
  /** Small fragment left by a diamond; it does not split again. */
  shard: boolean;
  slowImmune: boolean;
  /** Flies in a straight line over the maze; squares cannot reach it. */
  flying: boolean;
  /** Lives taken when it reaches the base. */
  livesCost: number;
  /** Simulation time of its birth, for the spawn animation. */
  born: number;
  /** Which spawner it came from. */
  lane: number;
  x: number;
  y: number;
  /** Unity localScale (0.3 for a plain enemy). */
  scale: number;
  hp: number;
  maxHp: number;
  speed: number;
  /** Distance walked so far: the bigger, the closer to the base. */
  travelled: number;
  /** Own path when the enemy is off its lane's path, otherwise null. */
  path: Cell[] | null;
  pathIndex: number;
  /** Heading in degrees, counter-clockwise from +X. */
  angle: number;
  slowUntil: number;
  /** Stasis or a quake: it cannot move until then. */
  frozenUntil: number;
  /** Takes more damage until then (gatling mark). */
  markedUntil: number;
  /** Cannot be hurt until then (boss phase change). */
  invulnerableUntil: number;
  /** Inside a warden's aura this step: damage is halved. */
  guarded: boolean;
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
  // final boss
  phase: number;
  nextJam: number;
}

export interface Tower {
  id: number;
  type: TowerType;
  damageType: DamageType;
  cell: Cell;
  x: number;
  y: number;
  level: number;
  /** Chosen at level 5. */
  evolution: Evolution | null;
  targeting: Targeting;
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
  /** An antimatter neighbour makes this tower's hits slow enemies too. */
  slowLink: boolean;
  /** Ion neighbours: they collect charge from the damage this tower deals. */
  ionLinks: Tower[];
  /** Next to both other shapes: damage bonus. */
  trinity: boolean;
  /** Where a triangle points, in degrees. */
  aim: number;
  builtAt: number;
  upgradedAt: number;
  /** Ion charge level (only used by ion towers). */
  charge: number;
  /** Simulation time at which the player started pressing the tower. */
  holdStart: number | null;
  /** True once the press lasted long enough to start an ion charge. */
  charging: boolean;
  /** Simulation time of the last shot, for the recoil animation. */
  lastShot: number;
  /** The final boss silenced it until then. */
  jammedUntil: number;
  /** Inferno: seconds each enemy has spent in the fire. */
  heat: Map<number, number>;
  /** Quake: time of the next shock. */
  nextPulse: number;
}

export interface Bullet {
  x: number;
  y: number;
  target: Enemy | null;
  speed: number;
  damage: number;
  damageType: DamageType;
  slows: boolean;
  /** Gatling rounds mark their target. */
  marks: boolean;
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
  slows: boolean;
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
  | { type: 'tilesChanged' }
  | { type: 'shake'; duration: number }
  | { type: 'moneySpent'; amount: number }
  | { type: 'towersChanged' }
  | { type: 'built'; tower: Tower }
  | { type: 'upgraded'; tower: Tower }
  | { type: 'evolved'; tower: Tower }
  | { type: 'sold'; x: number; y: number; color: Rgb; amount: number }
  | { type: 'hit'; x: number; y: number; color: Rgb }
  | { type: 'enemyDied'; x: number; y: number; kind: EnemyType; scale: number; bounty: number; mega: boolean; final: boolean }
  | { type: 'enemySpawned'; enemy: Enemy }
  | { type: 'healed'; x: number; y: number }
  | { type: 'ionBurst'; x: number; y: number; shape: TowerType }
  | { type: 'quake'; x: number; y: number; radius: number }
  | { type: 'waveStarted'; wave: number; bonus: number; boss: boolean }
  | { type: 'waveCleared'; wave: number }
  | { type: 'lifeLost'; x: number; y: number; lives: number }
  | { type: 'ability'; id: AbilityId; x: number; y: number }
  | { type: 'lanceImpact'; x: number; y: number; radius: number }
  | { type: 'aegisBlock'; x: number; y: number }
  | { type: 'combo'; count: number }
  | { type: 'bossPhase'; x: number; y: number; phase: number }
  | { type: 'jammed'; tower: Tower }
  | { type: 'win' }
  | { type: 'gameOver' }
  | { type: 'mapLoaded' };
