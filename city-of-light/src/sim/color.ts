import type { DamageType, Rgb, TileType } from './types';

export function rgb(r: number, g: number, b: number): Rgb {
  return { r, g, b };
}

export const WHITE = rgb(1, 1, 1);
export const ENEMY_COLOR = rgb(1, 0, 0);

export function damageTypeColor(type: DamageType): Rgb {
  switch (type) {
    case 'plasma':
      return rgb(0.15, 0.86, 1);
    case 'antimatter':
      return rgb(0.82, 0.15, 1);
    case 'ion':
      return rgb(1, 1, 0.15);
  }
}

export function tileTypeColor(type: TileType): Rgb {
  switch (type) {
    case 'damageBooster':
      return rgb(0, 1, 1);
    case 'obstacle':
      return rgb(1, 0, 0);
    case 'rangeBooster':
      return rgb(1, 0.92, 0.016);
    case 'normal':
      return WHITE;
  }
}

/** Hue in degrees (or -1 when undefined), saturation and value in [0, 1]. */
export function toHsv(c: Rgb): { h: number; s: number; v: number } {
  const min = Math.min(c.r, c.g, c.b);
  const max = Math.max(c.r, c.g, c.b);
  const delta = max - min;
  if (max < 1e-6 || delta < 1e-6) return { h: -1, s: 0, v: max };
  let h: number;
  if (c.r === max) h = (c.g - c.b) / delta;
  else if (c.g === max) h = 2 + (c.b - c.r) / delta;
  else h = 4 + (c.r - c.g) / delta;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s: delta / max, v: max };
}

export function fromHsv(h: number, s: number, v: number): Rgb {
  if (s === 0) return rgb(v, v, v);
  const sector = h / 60;
  const i = Math.trunc(sector);
  const f = sector - i;
  const p = v * (1 - s);
  const q = v * (1 - s * f);
  const t = v * (1 - s * (1 - f));
  switch (i) {
    case 0:
      return rgb(v, t, p);
    case 1:
      return rgb(q, v, p);
    case 2:
      return rgb(p, v, t);
    case 3:
      return rgb(p, q, v);
    case 4:
      return rgb(t, p, v);
    default:
      return rgb(v, p, q);
  }
}

/** Same hue and value, with the given saturation. */
export function withSaturation(c: Rgb, saturation: number): Rgb {
  const { h, v } = toHsv(c);
  return fromHsv(h, saturation, v);
}

/** The neon pair used everywhere: a pale core and a fully saturated glow. */
export function neonPair(c: Rgb, coreSaturation = 0.25): { core: Rgb; glow: Rgb } {
  const glow = withSaturation(c, 1);
  return { core: withSaturation(glow, coreSaturation), glow };
}

export function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = Math.min(1, Math.max(0, t));
  return rgb(a.r + (b.r - a.r) * k, a.g + (b.g - a.g) * k, a.b + (b.b - a.b) * k);
}

export function toHex(c: Rgb): number {
  const ch = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  return (ch(c.r) << 16) | (ch(c.g) << 8) | ch(c.b);
}

export function toCss(c: Rgb, alpha = 1): string {
  const ch = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  return `rgba(${ch(c.r)}, ${ch(c.g)}, ${ch(c.b)}, ${alpha})`;
}
