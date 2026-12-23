import { describe, expect, test } from 'vitest';
import type { Point } from '../../src/core/packs/types.ts';
import { arrowShape, edgeShapes, smooth, walk } from '../../src/render/shapes.ts';

/** An uneven shape with an inward corner, 100 units wide. */
const land: Point[] = [[0, 0], [40, 5], [60, 0], [100, 10], [95, 60], [60, 45], [40, 90], [5, 80]];
const windings: [string, Point[]][] = [['one way', land], ['the other way', [...land].reverse()]];
const isFinite = (points: Point[]) => points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y));

function toSegment([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const [dx, dy] = [bx - ax, by - ay];
  const along = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - dx * along, y - ay - dy * along);
}
const fromEdge = (point: Point, ring: Point[]) => Math.min(...ring.map((a, i) => toSegment(point, a, ring[(i + 1) % ring.length]!)));
const isInside = ([x, y]: Point, ring: Point[]) => ring.reduce((inside, [ax, ay], i) => {
  const [bx, by] = ring[(i + 1) % ring.length]!;
  return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !inside : inside;
}, false);

describe.each(windings)('the border of a province drawn %s', (_, ring) => {
  const step = 3;
  const deepest = (points: Point[]) => Math.max(...points.map((point) => fromEdge(point, ring)));

  test('a moat runs along the inside of the border', () => {
    const { moat, wall } = edgeShapes(ring, step, { moat: true, defended: false });
    expect([moat.length > 20, wall]).toEqual([true, []]);
    expect(moat.every((point) => isInside(point, ring))).toBe(true);
    expect(deepest(moat)).toBeLessThan(step);
  });

  test('a defended border is one line of merlons that point outwards', () => {
    const { moat, wall } = edgeShapes(ring, step, { moat: false, defended: true });
    expect([moat, wall.length % 4]).toEqual([[], 0]);
    expect(wall.length).toBeGreaterThan(40);
    expect(wall.filter((point) => isInside(point, ring)).length / wall.length).toBeGreaterThan(0.95);
    // Foot, tip, tip, foot: the tips are nearer to the border.
    const merlons = Array.from({ length: wall.length / 4 }, (_, i) => wall.slice(i * 4, i * 4 + 4));
    const outwards = merlons.filter(([foot, tip]) => fromEdge(tip!, ring) < fromEdge(foot!, ring));
    expect(outwards.length / merlons.length).toBeGreaterThan(0.95);
  });

  test('a wall behind a moat stands further inside and does not touch it', () => {
    const { moat, wall } = edgeShapes(ring, step, { moat: true, defended: true });
    expect(Math.min(...wall.map((point) => Math.min(...moat.map(([x, y]) => Math.hypot(point[0] - x, point[1] - y)))))).toBeGreaterThan(0.5 * step);
  });
});

test('a border without moat and defenders has no shapes', () => {
  expect(edgeShapes(land, 3, { moat: false, defended: false })).toEqual({ moat: [], wall: [] });
});

test.each([
  ['a triangle', [[0, 0], [10, 0], [5, 8]]],
  ['a line there and back', [[0, 0], [10, 0], [20, 0], [10, 0]]],
  ['one point', [[3, 3]]],
  ['the same point again', [[3, 3], [3, 3], [3, 3]]],
  ['nothing', []],
] as [string, Point[]][])('odd borders give numbers only: %s', (_, ring) => {
  const { moat, wall } = edgeShapes(ring, 2, { moat: true, defended: true });
  expect(isFinite([...moat, ...wall])).toBe(true);
});

test('a smooth line goes through its points and a walk along it keeps the distance', () => {
  const points: Point[] = [[0, 0], [10, 10], [20, 0]];
  const curve = smooth(points);
  for (const [x, y] of points) expect(Math.min(...curve.map(([cx, cy]) => Math.hypot(cx - x, cy - y)))).toBeLessThan(1e-9);
  const path = walk([[0, 0], [3, 0], [3, 4]]);
  expect(path.length).toBe(7);
  expect(path.at(5)).toMatchObject({ x: 3, y: 2, angle: Math.PI / 2 });
  expect([path.at(-1), path.at(99)]).toMatchObject([{ x: 0, y: 0 }, { x: 3, y: 4 }]);
});

test('an arrow starts at the tail, ends with its tip at the target and is as wide as asked', () => {
  const shape = arrowShape([[0, 0], [100, 0]], 10, false);
  expect(Math.max(...shape.map(([x]) => x))).toBeCloseTo(100);
  expect(Math.min(...shape.map(([x]) => x))).toBeCloseTo(0);
  const height = Math.max(...shape.map(([, y]) => y)) - Math.min(...shape.map(([, y]) => y));
  expect(height).toBeGreaterThan(9);
  expect(height).toBeLessThan(14);
  expect(arrowShape([[0, 0], [100, 0]], 10, true).length).toBe(shape.length + 1);
});

test('an arrow without length is not drawn', () => {
  expect(arrowShape([[5, 5], [5, 5]], 10, true)).toEqual([]);
  expect(arrowShape([], 10, false)).toEqual([]);
});
