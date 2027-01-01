import type { Point } from '../../core/packs/types.ts';
import { at, faint, shade, shape, stroke, type Context } from './pen.ts';
import type { Field } from './plan.ts';
import type { ReadyPlan } from './planner.ts';

const RICE = ['#6f9655', '#82a561', '#5f8a4f', '#a8ae62'] as const;
const UNBUILT = 0.33; // how strong fields show while they are being laid out

function drawField(c: Context, { quad, tone, turn, isLight }: Field, isFine: boolean): void {
  const color = RICE[Math.floor(tone * RICE.length)] ?? RICE[0];
  const [x, y] = quad.reduce<Point>(([sx, sy], [px, py]) => [sx + px / quad.length, sy + py / quad.length], [0, 0]);
  shape(c, quad, '#8fb0ac', 0);
  const inner = quad.map(([px, py]): Point => [x + (px - x) * 0.94, y + (py - y) * 0.94]);
  shape(c, inner, color, 0);
  const [a, b, d, e] = turn ? inner : [...inner.slice(1), ...inner.slice(0, 1)];
  if (isFine && a && b && d && e) {
    c.beginPath();
    for (let n = 1; n < 12; n++) {
      const t = n / 12;
      c.moveTo(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
      c.lineTo(e[0] + (d[0] - e[0]) * t, e[1] + (d[1] - e[1]) * t);
    }
    c.strokeStyle = shade(color, isLight ? 0.25 : -0.3);
    c.lineWidth = 0.45;
    c.setLineDash([1.2, 0.9]);
    c.stroke();
    c.setLineDash([]);
  }
  stroke(c, inner, '#5f6b43', 0.5, { isClosed: true });
}

function drawTerraces(c: Context, { tones, banks, cross }: NonNullable<ReadyPlan['terraces']>, isFine: boolean): void {
  c.lineJoin = c.lineCap = 'round';
  tones.forEach((path, i) => {
    c.fillStyle = RICE[i] ?? RICE[0];
    c.fill(path);
  });
  c.strokeStyle = '#a9c3b4';
  c.lineWidth = 1.5;
  if (isFine) c.stroke(banks);
  c.strokeStyle = '#4c5836';
  c.lineWidth = 0.65;
  c.stroke(banks);
  c.lineWidth = 0.45;
  if (isFine) c.stroke(cross);
}

/** All fields of a province. There are none until they are built; while they are, they show pale. */
export function drawFarm(c: Context, { outline, terraces, fields, granary }: ReadyPlan, isBuilt: boolean, isFine: boolean, drawGranary: () => void): void {
  faint(c, isBuilt ? 1 : UNBUILT, () => {
    if (terraces) {
      c.save();
      c.clip(outline);
      drawTerraces(c, terraces, isFine);
      c.restore();
    }
    for (const field of fields) drawField(c, field, isFine);
    if (granary) at(c, granary.x, granary.y, granary.angle, drawGranary);
  });
}
