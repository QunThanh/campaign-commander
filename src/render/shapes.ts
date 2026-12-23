import type { Point } from '../core/packs/types.ts';

/** Shapes of orders and borders as lists of points, in world units. Nothing here knows about a canvas. */

const CURVE_POINTS = 48;
const ARROW_POINTS = 30;
const OUTWARD_REACH = 3; // neighbours on each side that decide which way a border faces
const SMOOTHING = 5;
const ORIGIN: Point = [0, 0];

/** A curve through all the points (Catmull-Rom). */
export function smooth(points: Point[], count = CURVE_POINTS): Point[] {
  const [first, last] = [points[0], points.at(-1)];
  if (!first || !last || points.length < 3) return [...points];
  const padded = [first, ...points, last];
  const perPart = Math.ceil(count / (points.length - 1));
  const curve: Point[] = [];
  for (let i = 1; i < padded.length - 2; i++) {
    const [a, b, c, d] = padded.slice(i - 1, i + 3) as [Point, Point, Point, Point];
    for (let j = 0; j < perPart; j++) {
      const t = j / perPart;
      const at = (n: 0 | 1) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t);
      curve.push([at(0), at(1)]);
    }
  }
  return [...curve, last];
}

export interface Walk { length: number; at(distance: number): { x: number; y: number; angle: number } }

/** Finds the place at a distance along a line, and the direction there. */
export function walk(points: Point[]): Walk {
  const lengths = [0];
  points.forEach(([x, y], i) => {
    const before = points[i - 1];
    if (before) lengths.push((lengths[i - 1] ?? 0) + Math.hypot(x - before[0], y - before[1]));
  });
  const length = lengths.at(-1) ?? 0;
  const at = (distance: number) => {
    const wanted = Math.max(0, Math.min(length, distance));
    const found = lengths.findIndex((reached, i) => i > 0 && reached >= wanted);
    const end = found < 0 ? points.length - 1 : found;
    const [a, b] = [points[Math.max(0, end - 1)] ?? ORIGIN, points[end] ?? ORIGIN];
    const part = (lengths[end] ?? 0) - (lengths[end - 1] ?? 0);
    const share = part > 0 ? (wanted - (lengths[end - 1] ?? 0)) / part : 0;
    return { x: a[0] + (b[0] - a[0]) * share, y: a[1] + (b[1] - a[1]) * share, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  };
  return { length, at };
}

/** Outline of a broad arrow that narrows towards its head. A main arrow has a forked tail. */
export function arrowShape(points: Point[], width: number, forked: boolean): Point[] {
  const { length, at } = walk(smooth(points));
  if (!(length > 0)) return [];
  const head = Math.min(width * 1.05, length * 0.4);
  const body = length - head;
  const beside = (distance: number, side: number): Point => {
    const { x, y, angle } = at(distance);
    return [x + Math.sin(angle) * side, y - Math.cos(angle) * side];
  };
  const steps = Array.from({ length: ARROW_POINTS + 1 }, (_, i) => i / ARROW_POINTS);
  const side = (sign: number) => steps.map((t) => beside(body * t, sign * width * (0.5 - 0.28 * t ** 0.7)));
  const tip = at(length);
  const notch = forked ? [beside(Math.min(width * 0.45, body * 0.4), 0)] : [];
  return [...side(1), beside(body, width * 0.55), [tip.x, tip.y], beside(body, -width * 0.55), ...side(-1).reverse(), ...notch];
}

export const areaOf = (ring: Point[]): number =>
  ring.reduce((sum, [x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length] ?? [x, y];
    return sum + x * ny - nx * y;
  }, 0) / 2;

/** Closed lines; empty when there is nothing to draw. */
export interface EdgeShapes { moat: Point[]; wall: Point[] }

/** All of these are shares of a step. */
const POINT_SPACING = 0.4;
const MERLON = { width: 0.95, height: 0.85 };
const MOAT_INSIDE = 0.45;
const WALL_INSIDE = 1.15;
const WALL_BEHIND_MOAT = 2.05;
/** Where a line moved inwards comes closer to the border than this share of its distance, it has crossed itself. */
const CLOSEST = 0.96;

interface Border { points: Point[]; outward: Point[]; turn: number }

/** Even points along a border, rounded off, with the way out of the province at each. */
function borderOf(ring: Point[], step: number): Border | null {
  const [first] = ring;
  if (!first || !(step > 0)) return null;
  const { length, at } = walk([...ring, first]);
  if (!(length > 0)) return null;
  const count = Math.max(16, Math.round(length / (step * POINT_SPACING)));
  const wrap = (list: Point[], i: number): Point => list[(i + count) % count] ?? ORIGIN;
  let points = Array.from({ length: count }, (_, i): Point => {
    const { x, y } = at((i * length) / count);
    return [x, y];
  });
  for (let round = 0; round < SMOOTHING; round++) {
    const rough = points;
    points = rough.map(([x, y], i) => {
      const [[ax, ay], [bx, by]] = [wrap(rough, i - 1), wrap(rough, i + 1)];
      return [(x * 2 + ax + bx) / 4, (y * 2 + ay + by) / 4];
    });
  }
  const turn = areaOf(ring) > 0 ? 1 : -1;
  const outward = points.map((_, i): Point => {
    const [[ax, ay], [bx, by]] = [wrap(points, i - OUTWARD_REACH), wrap(points, i + OUTWARD_REACH)];
    const size = Math.hypot(bx - ax, by - ay) || 1;
    return [((by - ay) / size) * turn, (-(bx - ax) / size) * turn];
  });
  return { points, outward, turn };
}

/** Tells whether a point is nearer to any of the others than a distance. Looks only at those around it. */
function crowding(points: readonly Point[], distance: number): (point: Point) => boolean {
  const cells = new Map<string, Point[]>();
  const cellOf = (value: number) => Math.floor(value / distance);
  for (const point of points) {
    const key = `${cellOf(point[0])}/${cellOf(point[1])}`;
    const cell = cells.get(key);
    if (cell) cell.push(point);
    if (!cell) cells.set(key, [point]);
  }
  const around = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy] as const));
  return ([x, y]) => around.some(([dx, dy]) =>
    cells.get(`${cellOf(x) + dx}/${cellOf(y) + dy}`)?.some(([px, py]) => (px - x) ** 2 + (py - y) ** 2 < distance ** 2) ?? false);
}

/** The border moved inwards. In sharp corners it would cross itself, so points that come too close to the border are left out. */
function inner({ points, outward }: Border, distance: number): Point[] {
  const moved = points.map(([x, y], i): Point => {
    const [ox, oy] = outward[i] ?? ORIGIN;
    return [x - ox * distance, y - oy * distance];
  });
  const isTooClose = crowding(points, distance * CLOSEST);
  const kept = moved.filter((point) => !isTooClose(point));
  return kept.length > 8 ? kept : moved;
}

/** One line that steps in and out at right angles, like the top of a wall. */
function battlement(line: Point[], step: number, turn: number): Point[] {
  const [first] = line;
  if (!first) return [];
  const { length, at } = walk([...line, first]);
  const count = Math.max(4, Math.round(length / (step * MERLON.width) / 2) * 2);
  const height = step * MERLON.height * turn;
  return Array.from({ length: count }, (_, i): Point[] => {
    const { x, y, angle } = at((i * length) / count);
    const [foot, tip]: [Point, Point] = [[x, y], [x + Math.sin(angle) * height, y - Math.cos(angle) * height]];
    return i % 2 === 0 ? [foot, tip] : [tip, foot];
  }).flat();
}

/** Turns the border of a province into a moat, and into a wall with merlons while it is defended. */
export function edgeShapes(ring: Point[], step: number, { moat, defended }: { moat: boolean; defended: boolean }): EdgeShapes {
  const border = moat || defended ? borderOf(ring, step) : null;
  if (!border) return { moat: [], wall: [] };
  return {
    moat: moat ? inner(border, MOAT_INSIDE * step) : [],
    wall: defended ? battlement(inner(border, (moat ? WALL_BEHIND_MOAT : WALL_INSIDE) * step), step, border.turn) : [],
  };
}
