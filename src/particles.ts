/** Confetti burst for puzzle completion. */

import { CORAL, LAVENDER, MINT, PEACH, PINK, SUN, WHITE } from "./config";

const COLORS = [PINK, PEACH, SUN, MINT, LAVENDER, CORAL, WHITE];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
  size: number;
  rot: number;
  spin: number;
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export class Confetti {
  particles: Particle[] = [];

  burst(x: number, y: number, count = 120): void {
    for (let i = 0; i < count; i++) {
      const spd = randRange(80, 420);
      this.particles.push({
        x: x + randRange(-40, 40),
        y,
        vx: spd * randRange(-0.8, 0.8),
        vy: -spd * randRange(0.4, 1.0),
        life: randRange(1.4, 2.6),
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        size: Math.floor(randRange(6, 15)),
        rot: randRange(0, 6),
        spin: randRange(-8, 8),
      });
    }
  }

  update(dt: number): void {
    const alive: Particle[] = [];
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += 520 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
      if (p.life > 0) {
        alive.push(p);
      }
    }
    this.particles = alive;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      const alpha = Math.max(0, Math.min(1, p.life / 0.4));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(((p.rot * 20) * Math.PI) / 180);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.roundRect(-p.size, -p.size / 2, p.size * 2, p.size, 3);
      ctx.fill();
      ctx.restore();
    }
  }
}
