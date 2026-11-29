import { Container, Graphics, Sprite, Text } from 'pixi.js';
import { toHex } from '../sim/color';
import type { Rgb } from '../sim/types';
import { tex } from './assets';
import { type Layout, worldToScreenX, worldToScreenY } from './layout';

interface Particle {
  sprite: Sprite;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  total: number;
  size: number;
  drag: number;
}

interface Ring {
  x: number;
  y: number;
  from: number;
  to: number;
  life: number;
  total: number;
  color: number;
  width: number;
}

interface Floater {
  text: Text;
  x: number;
  y: number;
  life: number;
  total: number;
}

const MAX_PARTICLES = 420;
const MAX_FLOATERS = 28;

/**
 * Short-lived eye candy, in world coordinates: sparks, expanding rings and
 * floating figures. Purely visual: the simulation knows nothing about it.
 */
export class Effects {
  /** Sparks and rings glow: this layer goes under the bloom. */
  readonly glow = new Container();
  /** Figures stay crisp: this layer goes above the bloom. */
  readonly crisp = new Container();

  private layout!: Layout;
  private readonly particles: Particle[] = [];
  private readonly idle: Sprite[] = [];
  private readonly rings: Ring[] = [];
  private readonly ringGraphics = new Graphics();
  private readonly floaters: Floater[] = [];

  constructor() {
    this.glow.addChild(this.ringGraphics);
  }

  setLayout(layout: Layout): void {
    this.layout = layout;
  }

  clear(): void {
    for (const p of this.particles) {
      p.sprite.visible = false;
      this.idle.push(p.sprite);
    }
    this.particles.length = 0;
    this.rings.length = 0;
    for (const f of this.floaters) f.text.destroy();
    this.floaters.length = 0;
  }

  /** Sparks flying out of a point. Speeds and sizes are in world units. */
  burst(
    x: number,
    y: number,
    color: Rgb,
    count: number,
    options: { speed?: number; life?: number; size?: number; spread?: number; angle?: number; drag?: number } = {},
  ): void {
    const speed = options.speed ?? 1.2;
    const life = options.life ?? 0.5;
    const size = options.size ?? 0.09;
    const spread = options.spread ?? Math.PI * 2;
    const base = options.angle ?? 0;
    const tint = toHex(color);
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) return;
      const angle = base + (Math.random() - 0.5) * spread;
      const v = speed * (0.35 + Math.random() * 0.65);
      let sprite = this.idle.pop();
      if (!sprite) {
        sprite = new Sprite(tex('spark'));
        sprite.anchor.set(0.5);
        sprite.blendMode = 'add';
        this.glow.addChild(sprite);
      }
      sprite.visible = true;
      sprite.tint = tint;
      const total = life * (0.6 + Math.random() * 0.4);
      this.particles.push({
        sprite,
        x,
        y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v,
        life: total,
        total,
        size: size * (0.6 + Math.random() * 0.8),
        drag: options.drag ?? 2.5,
      });
    }
  }

  /** A circle growing from `from` to `to` world units while fading. */
  ring(x: number, y: number, color: Rgb, from: number, to: number, life = 0.45, width = 0.035): void {
    if (this.rings.length > 60) return;
    this.rings.push({ x, y, from, to, life, total: life, color: toHex(color), width });
  }

  /** A figure rising from a point, e.g. "+14". */
  floater(x: number, y: number, label: string, color: number, scale = 1): void {
    if (this.floaters.length >= MAX_FLOATERS) return;
    const text = new Text({
      text: label,
      style: {
        fontFamily: 'Exo',
        fontSize: Math.max(11, 0.2 * scale * this.layout.scale),
        fill: color,
        stroke: { color: 0x000000, width: 3 },
      },
    });
    text.anchor.set(0.5);
    this.crisp.addChild(text);
    this.floaters.push({ text, x, y, life: 0.9, total: 0.9 });
  }

  update(dt: number): void {
    const layout = this.layout;
    const s = layout.scale;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.visible = false;
        this.idle.push(p.sprite);
        this.particles[i] = this.particles[this.particles.length - 1];
        this.particles.pop();
        continue;
      }
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vy *= damp;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const k = p.life / p.total;
      p.sprite.position.set(worldToScreenX(layout, p.x), worldToScreenY(layout, p.y));
      p.sprite.scale.set((p.size * s * (0.4 + 0.6 * k)) / 16);
      p.sprite.alpha = Math.min(1, k * 1.6);
    }

    this.ringGraphics.clear();
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.rings.splice(i, 1);
        continue;
      }
      const k = 1 - r.life / r.total;
      const eased = 1 - (1 - k) * (1 - k);
      this.ringGraphics
        .circle(worldToScreenX(layout, r.x), worldToScreenY(layout, r.y), (r.from + (r.to - r.from) * eased) * s)
        .stroke({ width: Math.max(1, r.width * s * (1 - k * 0.6)), color: r.color, alpha: 1 - k });
    }

    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.life -= dt;
      if (f.life <= 0) {
        f.text.destroy();
        this.floaters.splice(i, 1);
        continue;
      }
      const k = 1 - f.life / f.total;
      f.text.position.set(worldToScreenX(layout, f.x), worldToScreenY(layout, f.y + 0.12 + 0.35 * k));
      f.text.alpha = k < 0.7 ? 1 : (1 - k) / 0.3;
    }
  }
}
