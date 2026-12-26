import type { Point } from '../../core/packs/types.ts';
import { FONT } from '../cards.ts';
import { BATTLE, chance, FALL, part, slowly } from './timing.ts';

// Fire, smoke, dust and words. All flat, all worked out from the time alone, in pixels of the draft around a point.

type Context = CanvasRenderingContext2D;
const INK = '#1b1a18';
const TAU = Math.PI * 2;
const FIRE = { edge: '#ef7d1d', core: '#fff3c4', bright: '#ffb63d', dark: '#d8521f', pale: '#ffe08a' };

/** Large ones are clouds: several rounds in one flat shape. */
const ROUND = [[0, 0, 1]] as const;
const CLOUD = [[0, 0, 0.72], [-0.72, 0.2, 0.5], [0.74, 0.16, 0.54], [-0.3, -0.46, 0.52], [0.36, -0.42, 0.56]] as const;

export function puff(context: Context, x: number, y: number, r: number, color: string, alpha: number): void {
  if (alpha <= 0 || r <= 0) return;
  context.globalAlpha = Math.min(1, alpha);
  context.fillStyle = color;
  context.beginPath();
  for (const [dx, dy, size] of r > 5 ? CLOUD : ROUND) {
    context.moveTo(x + (dx + size) * r, y + dy * r);
    context.arc(x + dx * r, y + dy * r, size * r, 0, TAU);
  }
  context.fill();
}

export function flame(context: Context, x: number, y: number, h: number, t: number, alpha: number): void {
  if (alpha <= 0) return;
  context.globalAlpha = alpha;
  const lean = Math.sin(t / 70 + x) * h * 0.14;
  for (const [color, size] of [['#d8421a', 1], ['#f5962a', 0.68], [FIRE.pale, 0.36]] as const) {
    const s = h * size * (1 + 0.1 * Math.sin(t / 45 + x * 3));
    context.fillStyle = color;
    context.beginPath();
    context.moveTo(x + lean * size, y - s);
    context.bezierCurveTo(x + s * 0.2, y - s * 0.6, x + s * 0.42, y - s * 0.3, x + s * 0.24, y);
    context.lineTo(x - s * 0.24, y);
    context.bezierCurveTo(x - s * 0.42, y - s * 0.3, x - s * 0.1, y - s * 0.5, x + lean * size, y - s);
    context.fill();
  }
}

/** The land burns red under the fight. Goes under the cards. */
export function ground(context: Context, [x, y]: Point, t: number): void {
  const alpha = Math.min(part(t, 0, 300), 1 - part(t, BATTLE.turns, BATTLE.over + 500));
  if (alpha <= 0) return;
  context.save();
  context.translate(x, y + 8);
  context.scale(1, 0.5);
  const glow = context.createRadialGradient(0, 0, 8, 0, 0, 112);
  glow.addColorStop(0, '#8a1509');
  glow.addColorStop(0.55, '#8a150999');
  glow.addColorStop(1, '#8a150900');
  context.globalAlpha = alpha * (0.68 + 0.1 * Math.sin(t / 60));
  context.fillStyle = glow;
  context.beginPath();
  context.arc(0, 0, 112, 0, TAU);
  context.fill();
  context.restore();
}

/** Dust where they run, smoke that hangs over the place for a while. */
export function clouds(context: Context, [x, y]: Point, t: number, isFront: boolean): void {
  for (let i = isFront ? 0 : 1; i < 26; i += 2) {
    const isSmoke = i % 3 === 0;
    const start = (isSmoke ? 520 : 180) + chance(i + 40) * 800;
    const p = (t - start) / (isSmoke ? 1700 : 720);
    if (p < 0 || p > 1) continue;
    const dx = (chance(i + 3) - 0.5) * 136;
    const dust = i % 4 === 1 ? '#cdb38a' : '#b0956c';
    const [up, r, color, strength] = isSmoke ? [46 * p, 6 + 15 * Math.sqrt(p), '#3b3430', 0.46] : [9 * p, 5 + 10 * Math.sqrt(p), dust, 0.62];
    puff(context, x + dx + (isSmoke ? p * 16 : 0), y + (isFront ? 12 : -2) - up + chance(i + 9) * 8, r, color, Math.sin(Math.PI * Math.sqrt(p)) * strength);
  }
}

/** A bright star with `points` tips. */
function star(context: Context, [x, y]: Point, points: number, reach: (i: number) => number, turn = 0): void {
  context.beginPath();
  for (let i = 0; i < points; i++) context.lineTo(x + Math.cos((i * TAU) / points + turn) * reach(i), y + Math.sin((i * TAU) / points + turn) * reach(i));
  context.closePath();
  context.lineJoin = 'round';
  context.strokeStyle = FIRE.edge;
  context.lineWidth = 2.6;
  context.stroke();
  context.fillStyle = FIRE.core;
  context.fill();
}

/** Where something explodes; `p` goes from 0 to 1. */
export function shine(context: Context, at: Point, p: number, size: number, seed: number): void {
  if (p < 0 || p > 1) return;
  context.globalAlpha = 1 - p ** 2;
  const r = size * (0.5 + 0.5 * Math.sqrt(p));
  star(context, at, 16, (i) => (i % 2 ? r * 0.42 : r * (0.8 + 0.4 * chance(i + seed))));
}

/** A flash with sparks at every blow; the first one is the largest. */
export function sparks(context: Context, [x, y]: Point, t: number): void {
  BATTLE.blows.forEach((blow, b) => {
    const p = (t - blow) / 260;
    if (p < 0 || p > 1) return;
    const isFirst = b === 0;
    const [cx, cy]: Point = isFirst ? [x, y - 8] : [x + (chance(b * 5) - 0.5) * 50, y - 8 + (chance(b * 9) - 0.5) * 16];
    const size = (isFirst ? 30 : 14) * (0.5 + 0.5 * Math.sqrt(p));
    context.globalAlpha = 1 - p ** 2;
    star(context, [cx, cy], 18, (i) => (i % 2 === 0 ? size * (0.8 + 0.35 * chance(i + b * 20)) : size * 0.38), b);
    context.lineCap = 'round';
    context.lineWidth = 2;
    for (let i = 0; i < (isFirst ? 16 : 8); i++) {
      const angle = chance(i + b * 31) * TAU;
      const r = size * 0.7 + (isFirst ? 46 : 26) * Math.sqrt(p) * (0.5 + chance(i + 70));
      const long = 8 * (1 - p);
      context.strokeStyle = i % 2 ? '#ffd45e' : FIRE.edge;
      context.beginPath();
      context.moveTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
      context.lineTo(cx + Math.cos(angle) * (r + long), cy + Math.sin(angle) * (r + long));
      context.stroke();
    }
    if (!isFirst) return;
    context.globalAlpha = (1 - p) * 0.9;
    context.strokeStyle = FIRE.core;
    context.lineWidth = 5 * (1 - p) + 1;
    context.beginPath();
    context.ellipse(x, y + 4, 20 + 90 * Math.sqrt(p), (20 + 90 * Math.sqrt(p)) * 0.45, 0, 0, TAU);
    context.stroke();
  });
}

export function embers(context: Context, [x, y]: Point, t: number): void {
  for (let i = 0; i < 16; i++) {
    const p = (t - 480 - chance(i + 200) * 1300) / 900;
    if (p < 0 || p > 1) continue;
    puff(context, x + (chance(i + 220) - 0.5) * 100 + Math.sin(p * 7 + i) * 5, y + 8 - p * 58, 1.7 * (1 - p * 0.5), i % 2 ? FIRE.bright : '#ef6a1d', 1 - p);
  }
}

/** The flag of whoever holds the field in the end. */
export function banner(context: Context, x: number, y: number, t: number, color: string): void {
  const up = slowly(part(t, BATTLE.turns + 60, BATTLE.turns + 320));
  const alpha = Math.min(up * 2, 1 - part(t, BATTLE.over - 20, BATTLE.over + 160));
  if (alpha <= 0) return;
  context.globalAlpha = Math.min(1, alpha);
  const top = y - 40 * up;
  const wave = Math.sin(t / 90) * 2.4;
  const cloth = new Path2D();
  cloth.moveTo(x, top);
  cloth.quadraticCurveTo(x + 11, top - 3 + wave, x + 24, top + 2);
  cloth.lineTo(x + 18, top + 7.5 + wave * 0.5);
  cloth.lineTo(x + 24, top + 14);
  cloth.quadraticCurveTo(x + 11, top + 9 + wave, x, top + 13);
  cloth.closePath();
  const pole = new Path2D();
  pole.moveTo(x, y + 5);
  pole.lineTo(x, top - 4);
  context.lineCap = context.lineJoin = 'round';
  for (const [line, wide] of [['#fff', 6.4], [INK, 3.6]] as const) {
    context.strokeStyle = line;
    context.lineWidth = wide;
    context.stroke(pole);
    context.stroke(cloth);
  }
  context.fillStyle = color;
  context.fill(cloth);
  context.strokeStyle = '#e6b55f';
  context.lineWidth = 1.5;
  context.stroke(pole);
}

/** The light of a bullet on its way; `p` goes from 0 to 1. */
export function tracer(context: Context, from: Point, to: Point, p: number): void {
  const at = (q: number): Point => [from[0] + (to[0] - from[0]) * q, from[1] + (to[1] - from[1]) * q];
  context.globalAlpha = 0.95 * (1 - p * 0.5);
  context.lineCap = 'round';
  for (const [color, wide] of [[FIRE.dark, 2.8], [FIRE.pale, 1.4]] as const) {
    context.strokeStyle = color;
    context.lineWidth = wide;
    context.beginPath();
    context.moveTo(...at(Math.max(0, p - 0.2)));
    context.lineTo(...at(Math.min(1, p)));
    context.stroke();
  }
}

/** Earth thrown up by shells. */
export function earth(context: Context, [x, y]: Point, t: number): void {
  BATTLE.blows.forEach((blow, b) => {
    const s = (t - blow) / 1000;
    if (s < 0 || s > 0.75) return;
    const cx = x + (b === 0 ? 0 : (chance(b * 5) - 0.5) * 50);
    for (let i = 0; i < 11; i++) {
      const vx = (chance(i + b * 17) - 0.5) * 130;
      const vy = -70 - chance(i + b * 23) * 100;
      puff(context, cx + vx * s, y + 6 + vy * s + 190 * s * s, 2.6 - s, i % 2 ? '#5a4631' : '#7d6446', 1 - s / 0.75);
    }
  });
}

/** What something burning leaves behind it on its way: `at` tells where it was. */
export function trail(context: Context, at: (p: number) => Point, p: number, { count, gap, size, isBurning }: { count: number; gap: number; size: number; isBurning: boolean }): void {
  for (let k = count; k > 0; k--) {
    if (p - k * gap <= 0) continue;
    const hot = k < 4 ? FIRE.bright : FIRE.dark;
    puff(context, ...at(p - k * gap), size - k * 0.4, isBurning ? hot : '#8b8175', (isBurning ? 0.85 : 0.45) - k * 0.055);
  }
}

/** The great cloud when a wall comes down. */
export function collapse(context: Context, [x, y]: Point, t: number): void {
  const colors = ['#8f8272', '#cbbb9f', '#b3a283'];
  for (let i = 0; i < 20; i++) {
    const p = (t - FALL - chance(i + 300) * 220) / (700 + chance(i + 310) * 900);
    if (p < 0 || p > 1) continue;
    const angle = Math.PI + (i / 19) * Math.PI;
    const far = 16 + 48 * Math.sqrt(p);
    puff(context, x + Math.cos(angle) * far * 1.25, y - 5 + Math.sin(angle) * far * 0.62, 7 + 14 * Math.sqrt(p), colors[i % 3] ?? '', 0.72 * (1 - p));
  }
}

/** Words that rise and are gone again. */
export function rising(context: Context, text: string, [x, y]: Point, t: number, { from, to }: { from: number; to: number }, color: string, size = 23): void {
  const p = part(t, from, to);
  if (p <= 0 || p >= 1) return;
  context.globalAlpha = Math.min(1, p * 8, (1 - p) * 4);
  context.font = `700 ${size}px ${FONT}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.lineJoin = 'round';
  context.lineWidth = 5;
  context.strokeStyle = INK;
  context.fillStyle = color;
  const top = y - 26 * (1 - (1 - p) ** 2);
  context.strokeText(text, x, top);
  context.fillText(text, x, top);
}
