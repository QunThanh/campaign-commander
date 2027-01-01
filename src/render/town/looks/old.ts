import type { Point } from '../../../core/packs/types.ts';
import { around, at, atGates, between, box, fallenSides, hasTower, INK, shade, shadow, SHADOW, shape, sidesOf, stroke, type Context } from '../pen.ts';
import { CORNERS, seeded } from '../plan.ts';
import type { Look } from './look.ts';

const STONE = '#9b988d';
const WATER = '#7c9fac';
const WOOD = '#a58a66';
const ROOFS = 4;

/** A roof with its ridge along y: one slope lies in the light, the other in the shade. */
function gateRoof(c: Context, x: number, y: number, w: number, h: number, color: string): void {
  shadow(c, x, y, w, h, 2.4);
  const end = Math.min(0.9 * w * 0.5, h * 0.42);
  const [from, until]: [Point, Point] = [[x + w / 2, y + end], [x + w / 2, y + h - end]];
  const corners: [Point, Point, Point, Point] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const [a, b, d, e] = corners;
  shape(c, [a, e, until, from], shade(color, 0.12), 0);
  shape(c, [b, d, until, from], shade(color, -0.2), 0);
  shape(c, [a, from, b], shade(color, 0.02), 0);
  shape(c, [e, until, d], shade(color, -0.1), 0);
  stroke(c, [from, until], shade(color, 0.42), 0.45);
  stroke(c, corners, INK, 0.5, { isClosed: true });
}

function rubble(c: Context, { from, to }: { from: Point; to: Point }, side: number, isFine: boolean): void {
  const random = seeded(`rubble${side}`);
  stroke(c, [from, to], '#a99a7c', 8);
  for (let n = 0; n < (isFine ? 60 : 24); n++) {
    const [px, py] = between(from, to, random());
    const [x, y, r] = [px + (random() - 0.5) * 10, py + (random() - 0.5) * 10, 0.5 + random() * 1.1];
    at(c, x, y, random() * 3, () => {
      shape(c, box(-r + 0.4, -r * 0.7 + 0.4, r * 2, r * 1.4), SHADOW, 0);
      shape(c, box(-r, -r * 0.7, r * 2, r * 1.4), shade(STONE, random() * 0.4 - 0.25), 0.2);
    });
  }
}

function tower(c: Context, size: number, isFine: boolean): void {
  const square = (inset: number) => box(-size + inset, -size + inset, (size - inset) * 2, (size - inset) * 2);
  shape(c, box(-size + 2, -size + 2, size * 2, size * 2), SHADOW, 0);
  shape(c, square(0), shade(STONE, -0.1), 0.6);
  if (isFine) stroke(c, square(0.8), shade(STONE, -0.4), 1, { dash: [1, 1], isClosed: true });
  shape(c, square(1.7), shade(STONE, 0.2), 0.3);
}

function wall(c: Context, health: number, bends: readonly number[], isFine: boolean): void {
  const ring = around(102, bends);
  const isFallen = fallenSides(health);
  c.lineCap = 'butt';
  sidesOf(ring).forEach((side, i) => {
    if (isFallen(i)) return rubble(c, side, i, isFine);
    const { from, to } = side;
    const line: Point[] = [from, to];
    stroke(c, line.map(([x, y]): Point => [x + 2, y + 2]), SHADOW, 6.4);
    stroke(c, line, INK, 7);
    stroke(c, line, shade(STONE, -0.12), 6);
    // The walk on top lies between two parapets with their gaps.
    stroke(c, line, shade(STONE, 0.3), 3.2);
    if (isFine) stroke(c, line, shade(STONE, -0.3), 5.9, { dash: [0.5, 1.9] });
    stroke(c, line, shade(STONE, 0.24), 3.4);
  });
  ring.forEach(([x, y], i) => { if (hasTower(isFallen, i)) at(c, x, y, Math.atan2(y, x), () => tower(c, 5, isFine)); });
  atGates(c, bends, (reach) => {
    const middle = 102 * reach;
    shape(c, box(middle - 6, -10, 12, 20), shade(STONE, -0.1), 0.6);
    gateRoof(c, middle - 4.4, -8.6, 8.8, 17.2, '#6f6252');
  });
}

/** Short strokes down both banks. */
function drawBanks(c: Context, bends: readonly number[]): void {
  c.strokeStyle = '#6d5f4699';
  c.lineWidth = 0.45;
  c.beginPath();
  for (const [inner, outer] of [[112.4, 115], [127.2, 129.8]] as const) {
    const [near, far] = [sidesOf(around(inner, bends)), sidesOf(around(outer, bends))];
    for (let i = 0; i < CORNERS; i++) {
      const [here, there] = [near[i], far[i]];
      if (!here || !there) continue;
      for (let n = 0; n < 22; n++) {
        c.moveTo(...between(here.from, here.to, n / 22));
        c.lineTo(...between(there.from, there.to, n / 22));
      }
    }
  }
  c.stroke();
}

function moat(c: Context, bends: readonly number[], isFine: boolean): void {
  c.lineJoin = 'round';
  for (const [r, color, width] of [[121, '#b9a67f', 18], [121, '#5d5340', 12.4], [121, WATER, 11.4], [119.4, '#93b3bb', 3]] as const) stroke(c, around(r, bends), color, width, { isClosed: true });
  if (isFine) drawBanks(c, bends);
  atGates(c, bends, (reach) => {
    const middle = 121 * reach;
    shadow(c, middle - 9, -3.6, 18, 7.2, 1.2);
    shape(c, box(middle - 9, -3.6, 18, 7.2), WOOD, 0.5);
    if (!isFine) return;
    c.beginPath();
    for (let x = middle - 8; x < middle + 9; x += 1.5) { c.moveTo(x, -3.6); c.lineTo(x, 3.6); }
    c.strokeStyle = '#6c5638';
    c.lineWidth = 0.25;
    c.stroke();
  });
}

/** Walls of stone and a moat with water. */
export const old: Look = {
  ground: '#dfd2b2', street: '#cdbd98',
  roads: [['#857352', 5.2], ['#dccfae', 4.2]],
  houseOf: ({ tone, hasWing }) => `house-${Math.min(ROOFS - 1, Math.floor(tone * ROOFS)) + (hasWing ? ROOFS : 0)}`,
  wall, moat,
};
