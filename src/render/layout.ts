import { CELL } from '../sim/types';

export interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** Where the playfield sits on screen, recomputed on every resize or map change. */
export interface Layout {
  width: number;
  height: number;
  /** Pixels per world unit. */
  scale: number;
  /** Screen position of the map's top-left corner. */
  originX: number;
  originY: number;
  mapWidth: number;
  mapHeight: number;
}

/** Fits the map in the screen area left free by the interface. */
export function computeLayout(width: number, height: number, mapWidth: number, mapHeight: number, insets: Insets): Layout {
  const pad = Math.max(6, Math.round(Math.min(width, height) * 0.015));
  const areaW = Math.max(40, width - insets.left - insets.right - 2 * pad);
  const areaH = Math.max(40, height - insets.top - insets.bottom - 2 * pad);
  const cell = Math.min(areaW / mapWidth, areaH / mapHeight);
  return {
    width,
    height,
    scale: cell / CELL,
    originX: Math.round(insets.left + pad + (areaW - cell * mapWidth) / 2),
    originY: Math.round(insets.top + pad + (areaH - cell * mapHeight) / 2),
    mapWidth,
    mapHeight,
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
