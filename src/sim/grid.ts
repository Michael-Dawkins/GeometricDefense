import { CELL, type Cell } from './types';

export interface MapData {
  dimensions: { width: number; height: number };
  cells: {
    walls: { x: number; y: number }[];
    spawners: { x: number; y: number }[];
    goals: { x: number; y: number }[];
    damageBoosters: { x: number; y: number }[];
    rangeBoosters?: { x: number; y: number }[];
  };
}

/** The playfield: cells, obstacles and the A* path finder of the original game. */
export class Grid {
  readonly width: number;
  readonly height: number;
  readonly cells: Cell[] = [];
  /** One cell per spawner. */
  readonly starts: Cell[];
  /** The first spawner. */
  readonly start: Cell;
  readonly goal: Cell;

  constructor(data: MapData) {
    this.width = data.dimensions.width;
    this.height = data.dimensions.height;
    for (let x = 0; x < this.width; x++) {
      for (let y = 0; y < this.height; y++) {
        this.cells.push({
          x,
          y,
          index: x * this.height + y,
          obstacle: false,
          tile: 'normal',
          tower: null,
          g: 0,
          h: 0,
          parent: null,
        });
      }
    }
    for (const wall of data.cells.walls) {
      const cell = this.at(wall.x, wall.y);
      if (!cell) continue;
      cell.obstacle = true;
      cell.tile = 'obstacle';
    }
    for (const booster of data.cells.damageBoosters) {
      const cell = this.at(booster.x, booster.y);
      if (cell) cell.tile = 'damageBooster';
    }
    for (const booster of data.cells.rangeBoosters ?? []) {
      const cell = this.at(booster.x, booster.y);
      if (cell) cell.tile = 'rangeBooster';
    }
    this.starts = data.cells.spawners.map((s) => this.mustAt(s.x, s.y));
    this.start = this.starts[0];
    this.goal = this.mustAt(data.cells.goals[0].x, data.cells.goals[0].y);
  }

  at(x: number, y: number): Cell | null {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return null;
    return this.cells[x * this.height + y];
  }

  private mustAt(x: number, y: number): Cell {
    const cell = this.at(x, y);
    if (!cell) throw new Error(`Cell ${x},${y} is outside the map`);
    return cell;
  }

  /** Cell containing a world position, or null outside the map. */
  atPos(px: number, py: number): Cell | null {
    return this.at(Math.floor(px / CELL), Math.floor(py / CELL));
  }

  centerX(cell: Cell): number {
    return cell.x * CELL + CELL / 2;
  }

  centerY(cell: Cell): number {
    return cell.y * CELL + CELL / 2;
  }

  /** Left, up, right, bottom neighbours that exist. */
  directNeighbours(cell: Cell): Cell[] {
    const out: Cell[] = [];
    for (const [dx, dy] of [
      [-1, 0],
      [0, 1],
      [1, 0],
      [0, -1],
    ]) {
      const n = this.at(cell.x + dx, cell.y + dy);
      if (n) out.push(n);
    }
    return out;
  }

  private walkableNeighbours(cell: Cell): Cell[] {
    const out: Cell[] = [];
    // Same order as the original: top, right, bottom, left. It decides which
    // of several equally short paths is picked.
    for (const [dx, dy] of [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
    ]) {
      const n = this.at(cell.x + dx, cell.y + dy);
      if (n && !n.obstacle) out.push(n);
    }
    return out;
  }

  /**
   * A* with a Manhattan heuristic, ported as is (open list kept sorted by F,
   * newest first among equal scores) so paths have the same shape as in the
   * original game. Returns the cells from origin to destination, or null.
   */
  findPath(origin: Cell, destination: Cell): Cell[] | null {
    const open: Cell[] = [];
    const closed = new Set<Cell>();
    const inOpen = new Set<Cell>();
    const insert = (cell: Cell) => {
      const f = cell.g + cell.h;
      let i = 0;
      for (; i < open.length; i++) {
        if (f <= open[i].g + open[i].h) break;
      }
      open.splice(i, 0, cell);
      inOpen.add(cell);
    };

    origin.g = 0;
    origin.h = 0;
    origin.parent = null;
    insert(origin);

    while (open.length > 0) {
      const current = open.shift() as Cell;
      inOpen.delete(current);
      closed.add(current);

      if (current === destination) {
        const path: Cell[] = [];
        for (let c: Cell | null = current; c; c = c.parent) path.push(c);
        path.reverse();
        return path;
      }

      for (const next of this.walkableNeighbours(current)) {
        if (closed.has(next)) continue;
        if (!inOpen.has(next)) {
          next.parent = current;
          next.g = current.g + 1;
          next.h = Math.abs(destination.x - next.x) + Math.abs(destination.y - next.y);
          insert(next);
        } else if (current.g + 1 < next.g) {
          // The original updates the score but keeps the old parent.
          next.g = current.g + 1;
          open.splice(open.indexOf(next), 1);
          insert(next);
        }
      }
    }
    return null;
  }
}
