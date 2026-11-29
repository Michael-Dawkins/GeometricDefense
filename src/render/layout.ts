import { CELL } from '../sim/types';

/** Where everything goes on screen, recomputed on every resize or map change. */
export interface Layout {
  width: number;
  height: number;
  /** Two-row bottom bar, for narrow (portrait) screens. */
  compact: boolean;
  /** Size in pixels of one HUD design unit. */
  u: number;
  hudTop: number;
  hudHeight: number;
  /** Pixels per world unit. */
  scale: number;
  /** Screen position of the map's top-left corner. */
  originX: number;
  originY: number;
  mapWidth: number;
  mapHeight: number;
  /** Side of the play / pause button, in pixels. */
  pauseSize: number;
}

/** Height of one HUD row in design units. */
export const HUD_ROW = 165;

export function computeLayout(width: number, height: number, mapWidth: number, mapHeight: number): Layout {
  const compact = width < height * 1.1;
  const rows = compact ? 2 : 1;
  const designWidth = compact ? 1000 : 1920;
  const u = Math.min(width / designWidth, (height * (compact ? 0.24 : 0.2)) / (HUD_ROW * rows));
  const hudHeight = Math.round(HUD_ROW * rows * u);
  const hudTop = height - hudHeight;
  const pauseSize = Math.max(34, Math.min(72, 75 * u * (compact ? 1.5 : 1)));

  const pad = Math.max(6, Math.round(Math.min(width, height) * 0.012));
  const fit = (top: number) => {
    const cell = Math.min((width - 2 * pad) / mapWidth, (hudTop - top - 2 * pad) / mapHeight);
    return { cell, top };
  };
  let { cell, top } = fit(0);
  // Keep the pause button clear of the map when the map uses the full width.
  if ((width - cell * mapWidth) / 2 < pauseSize + 2 * pad) ({ cell, top } = fit(pauseSize + pad));

  const pixelWidth = cell * mapWidth;
  const pixelHeight = cell * mapHeight;
  return {
    width,
    height,
    compact,
    u,
    hudTop,
    hudHeight,
    scale: cell / CELL,
    originX: Math.round((width - pixelWidth) / 2),
    originY: Math.round(top + (hudTop - top - pixelHeight) / 2),
    mapWidth,
    mapHeight,
    pauseSize,
  };
}

export function worldToScreenX(layout: Layout, x: number): number {
  return layout.originX + x * layout.scale;
}

export function worldToScreenY(layout: Layout, y: number): number {
  return layout.originY + (layout.mapHeight * CELL - y) * layout.scale;
}

export function screenToWorldX(layout: Layout, x: number): number {
  return (x - layout.originX) / layout.scale;
}

export function screenToWorldY(layout: Layout, y: number): number {
  return layout.mapHeight * CELL - (y - layout.originY) / layout.scale;
}
