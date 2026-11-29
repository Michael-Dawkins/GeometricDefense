/** Axis-aligned boxes given by centre and half extents. */
export function boxesOverlap(
  ax: number,
  ay: number,
  ahx: number,
  ahy: number,
  bx: number,
  by: number,
  bhx: number,
  bhy: number,
): boolean {
  return Math.abs(ax - bx) < ahx + bhx && Math.abs(ay - by) < ahy + bhy;
}

export function circleOverlapsBox(cx: number, cy: number, radius: number, bx: number, by: number, half: number): boolean {
  const dx = Math.max(Math.abs(cx - bx) - half, 0);
  const dy = Math.max(Math.abs(cy - by) - half, 0);
  return dx * dx + dy * dy < radius * radius;
}

/**
 * Oriented box (starting at `tail`, extending `length` along the unit
 * direction, `width` wide) against an axis-aligned square.
 */
export function beamOverlapsBox(
  tailX: number,
  tailY: number,
  dx: number,
  dy: number,
  length: number,
  width: number,
  bx: number,
  by: number,
  half: number,
): boolean {
  const hl = length / 2;
  const hw = width / 2;
  const relX = tailX + dx * hl - bx;
  const relY = tailY + dy * hl - by;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (Math.abs(relX) >= half + adx * hl + ady * hw) return false;
  if (Math.abs(relY) >= half + ady * hl + adx * hw) return false;
  if (Math.abs(relX * dx + relY * dy) >= hl + half * (adx + ady)) return false;
  if (Math.abs(-relX * dy + relY * dx) >= hw + half * (adx + ady)) return false;
  return true;
}
