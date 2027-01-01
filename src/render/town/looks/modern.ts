import type { Point } from '../../../core/packs/types.ts';
import { around, at, atGates, between, box, fallenSides, hasTower, INK, shade, shadow, SHADOW, shape, sidesOf, stroke, TAU, type Context } from '../pen.ts';
import { seeded } from '../plan.ts';
import type { Look } from './look.ts';

const CONCRETE = '#a5a49e';
const ASPHALT = '#77787a';
const PAINT = '#e9e7df';
const ROOFS = 6;
const BLOCKS_WITHIN = 230; // the houses next to the middle have several floors

/** A flat roof with a raised edge. */
function slab(c: Context, x: number, y: number, w: number, h: number, color: string): void {
  shadow(c, x, y, w, h, 1.8);
  shape(c, box(x, y, w, h), shade(color, -0.18), 0.5);
  shape(c, box(x + 0.8, y + 0.8, w - 1.6, h - 1.6), shade(color, 0.14), 0);
}

function bunker(c: Context): void {
  const hexagon = (r: number, move = 0) => Array.from({ length: 6 }, (_, n): Point => [Math.cos((n * TAU) / 6) * r + move, Math.sin((n * TAU) / 6) * r + move]);
  shape(c, hexagon(7, 1.8), SHADOW, 0);
  shape(c, hexagon(7), '#96958f', 0.6);
  shape(c, hexagon(5), '#bab9b3', 0.3);
  // The slit looks outwards, with a gun in it.
  shape(c, box(4.6, -2.6, 1.3, 5.2), '#24211f', 0);
  shape(c, box(4.6, -0.4, 5, 0.8), '#3c3f3f', 0);
}

function rubble(c: Context, { from, to }: { from: Point; to: Point }, side: number, isFine: boolean): void {
  const random = seeded(`rubble${side}`);
  stroke(c, [from, to], '#a09a8b', 7);
  for (let n = 0; n < (isFine ? 46 : 20); n++) {
    const [px, py] = between(from, to, random());
    const r = 0.6 + random() * 1.3;
    at(c, px + (random() - 0.5) * 10, py + (random() - 0.5) * 10, random() * 3, () => shape(c, box(-r, -r * 0.6, r * 2, r * 1.2), shade(CONCRETE, random() * 0.4 - 0.25), 0.2));
  }
}

/** Concrete between bunkers, with the same sides falling as in the old times. */
function wall(c: Context, health: number, bends: readonly number[], isFine: boolean): void {
  const ring = around(102, bends);
  const isFallen = fallenSides(health);
  c.lineCap = 'butt';
  sidesOf(ring).forEach((side, i) => {
    if (isFallen(i)) return rubble(c, side, i, isFine);
    const line: Point[] = [side.from, side.to];
    stroke(c, line.map(([x, y]): Point => [x + 1.6, y + 1.6]), SHADOW, 4);
    stroke(c, line, INK, 4.4);
    stroke(c, line, CONCRETE, 3.6);
    stroke(c, line, '#c9c8c2', 1.6);
    // Joints between the slabs.
    if (isFine) stroke(c, line, '#6f6e69', 3.6, { dash: [0.4, 5] });
  });
  ring.forEach(([x, y], i) => { if (hasTower(isFallen, i)) at(c, x, y, Math.atan2(y, x), () => bunker(c)); });
  atGates(c, bends, (reach) => {
    const middle = 102 * reach;
    shape(c, box(middle - 5, -5, 10, 10), ASPHALT, 0);
    for (const y of [-9.5, 4.5]) slab(c, middle - 4, y, 8, 5, CONCRETE);
    stroke(c, [[middle + 1, -4.4], [middle + 1, 4.4]], '#c7473a', 0.9, { dash: [1.3, 1.3] });
  });
}

/** A trench in zigzag between rows of sandbags, and wire outside of it. */
function moat(c: Context, bends: readonly number[], isFine: boolean): void {
  c.lineJoin = 'miter';
  const ring = around(119, bends);
  const zigzag = sidesOf(ring).flatMap(({ from, to }) => {
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const long = Math.hypot(dx, dy) || 1;
    return Array.from({ length: 8 }, (_, n): Point => {
      const [[x, y], side] = [between(from, to, (n + 0.5) / 8), n % 4 < 2 ? 2.6 : -2.6];
      return [x + (dy / long) * side, y - (dx / long) * side];
    });
  });
  const line = (points: readonly Point[], color: string, width: number, dash: number[] = []) => stroke(c, points, color, width, { dash, isClosed: true });
  line(ring, '#b39d72', 17);
  line(zigzag, '#7b6a4b', 8.6);
  line(zigzag, '#d0bd92', 7.8, [1.9, 0.5]);
  line(zigzag, '#4a3c29', 4.6);
  line(zigzag, '#6b583b', 2.8);
  const wire = around(131, bends);
  line(wire, '#55565799', 0.5);
  if (isFine) line(wire, '#555657', 2.2, [0.35, 2.4]);
  atGates(c, bends, (reach) => {
    const middle = 121 * reach;
    shadow(c, middle - 10, -4, 22, 8, 1);
    shape(c, box(middle - 10, -4, 22, 8), '#8f8e88', 0.4);
    if (isFine) stroke(c, [[middle - 9, 0], [middle + 11, 0]], PAINT, 0.5, { dash: [2, 1.6] });
  });
}

/** Bunkers and trenches. */
export const modern: Look = {
  ground: '#cbc8bd', street: '#8e8e89',
  roads: [['#55554f', 5.6], ['#85857f', 4.8], [PAINT, 0.45, [3, 3]]],
  houseOf: ({ x, y, tone, hasWing }) => `house-${hasWing && Math.hypot(x, y) < BLOCKS_WITHIN ? ROOFS : Math.min(ROOFS - 1, Math.floor(tone * ROOFS))}`,
  wall, moat,
};
