import type { Bundle, MapPack, Terrain } from '../../core/packs/types.ts';
import { codeAt } from '../../core/packs/raster.ts';
import { townSpot, type TownSpot } from './spot.ts';

/** Which squares of the map are land, 1 for each that is. */
export interface LandMask { x: number; y: number; step: number; cols: number; rows: number; cells: Uint8Array }
export interface LandInput {
  mountains: MapPack['mountains'];
  rivers: MapPack['rivers'];
  towns: { id: string; terrain: Terrain; spot: TownSpot }[];
  mask: LandMask;
}
export type Height = (x: number, y: number) => number;

const BUCKET = 40; // units of the map
const MASK_STEP = 2;
const MASK_MARGIN = 60; // mountains and slopes reach no further from their middle

export const smooth = (from: number, to: number, value: number): number => {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

// ---------- Noise ----------
/** From 0 to 1, always the same for the same two whole numbers. */
export const hash = (x: number, y: number): number => {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
/** From 0 to 1. With a `period` it repeats, so that pictures of it can be laid side by side. */
export function noise(x: number, y: number, period = 0): number {
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [smooth(0, 1, x - x0), smooth(0, 1, y - y0)];
  const wrap = (n: number) => (period ? ((n % period) + period) % period : n);
  const [a, b, d, e] = [hash(wrap(x0), wrap(y0)), hash(wrap(x0 + 1), wrap(y0)), hash(wrap(x0), wrap(y0 + 1)), hash(wrap(x0 + 1), wrap(y0 + 1))];
  return (a + (b - a) * u) * (1 - v) + (d + (e - d) * u) * v;
}
export function layered(x: number, y: number, layers = 3, period = 0): number {
  let [sum, all, size] = [0, 0, 1];
  for (let i = 0; i < layers; i++) {
    sum += noise(x / size + i * 17, y / size + i * 17, period / size) * size;
    all += size;
    size /= 2;
  }
  return sum / all;
}

// ---------- The mask ----------
/** Land around everything that can make it rise. */
export function landMask({ map, rasters }: Pick<Bundle, 'map' | 'rasters'>): LandMask {
  const points = [...map.provinces.map(({ x, y }) => [x, y] as const), ...map.mountains.map(([x, y]) => [x, y] as const)];
  const snap = (value: number) => Math.floor(value / MASK_STEP) * MASK_STEP;
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const least = (list: number[]) => snap(list.reduce((a, b) => Math.min(a, b), Infinity) - MASK_MARGIN);
  const most = (list: number[]) => list.reduce((a, b) => Math.max(a, b), -Infinity) + MASK_MARGIN;
  if (points.length === 0) return { x: 0, y: 0, step: MASK_STEP, cols: 0, rows: 0, cells: new Uint8Array() };
  const [x, y] = [least(xs), least(ys)];
  const [cols, rows] = [Math.ceil((most(xs) - x) / MASK_STEP), Math.ceil((most(ys) - y) / MASK_STEP)];
  const cells = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const [px, py] = [x + (col + 0.5) * MASK_STEP, y + (row + 0.5) * MASK_STEP];
    if (codeAt(rasters, 'base', px, py) > 0 || codeAt(rasters, 'provinces', px, py) > 0) cells[row * cols + col] = 1;
  }
  return { x, y, step: MASK_STEP, cols, rows, cells };
}

/** Everything that shapes the land of a map. */
export const landInput = (bundle: Pick<Bundle, 'map' | 'outlines' | 'rasters'>): LandInput => {
  const { mountains, rivers, provinces } = bundle.map;
  const towns = provinces.map(({ id, terrain, x, y }) => ({ id, terrain, spot: townSpot(bundle.outlines[id] ?? [], [x, y]) }));
  return { mountains, rivers, towns, mask: landMask(bundle) };
};

/** From 0, sea, to 1, land, smooth in between. */
function drynessOf({ x, y, step, cols, rows, cells }: LandMask): Height {
  return (px, py) => {
    const [u, v] = [(px - x) / step - 0.5, (py - y) / step - 0.5];
    const [col, row] = [Math.floor(u), Math.floor(v)];
    if (col < 0 || row < 0 || col >= cols - 1 || row >= rows - 1) return 0;
    const [a, b, i] = [u - col, v - row, row * cols + col];
    const at = (n: number) => cells[n] ?? 0;
    return (at(i) * (1 - a) + at(i + 1) * a) * (1 - b) + (at(i + cols) * (1 - a) + at(i + cols + 1) * a) * b;
  };
}

// ---------- What makes the land rise and where it stays flat ----------
type Item = readonly [x: number, y: number, size: number];
const SLOPES: Partial<Record<Terrain, { count: number; size: number }>> = { mountain: { count: 7, size: 6.5 }, hills: { count: 3, size: 4.2 } };
const seedOf = (text: string): number => [...text].reduce((sum, letter) => (Math.imul(sum, 31) + letter.charCodeAt(0)) | 0, 7);

/** In the highlands a town lies between slopes, also where the map has no mountain sign close to it. */
const slopesOf = (towns: LandInput['towns']): Item[] => towns.flatMap(({ id, terrain, spot }, n) => {
  const { count, size } = SLOPES[terrain] ?? { count: 0, size: 0 };
  return Array.from({ length: count }, (_, i): Item => {
    const [angle, away] = [((i + hash(seedOf(id), i)) / count) * Math.PI * 2, 21 + hash(n, i + 50) * 15];
    return [spot.x + Math.cos(angle) * away, spot.y + Math.sin(angle) * away, size];
  });
});

/** Points along the rivers, close enough to measure how far away the water is. */
const waterPoints = (rivers: LandInput['rivers']): Item[] => rivers.flatMap(({ lines }) => lines.flatMap((line) => line.flatMap(([x, y], i) => {
  const to = line[i + 1];
  if (!to) return [];
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - x, to[1] - y) / 2.5));
  return Array.from({ length: steps }, (_, n): Item => [x + ((to[0] - x) * n) / steps, y + ((to[1] - y) * n) / steps, 0]);
})));

/** Looks up what lies within `reach` of a point without going through all of it. */
function sorted(items: readonly Item[], reach: number): (x: number, y: number) => readonly Item[] {
  const buckets = new Map<string, Item[]>();
  const of = (value: number) => Math.floor(value / BUCKET);
  for (const item of items) {
    for (let col = of(item[0] - reach); col <= of(item[0] + reach); col++) for (let row = of(item[1] - reach); row <= of(item[1] + reach); row++) {
      const key = `${col}/${row}`;
      const bucket = buckets.get(key);
      if (bucket) bucket.push(item);
      if (!bucket) buckets.set(key, [item]);
    }
  }
  return (x, y) => buckets.get(`${of(x)}/${of(y)}`) ?? [];
}

/** How high the land lies at a point of the map: from 0, flat, to 1, the highest. */
export function makeHeight({ mountains, rivers, towns, mask }: LandInput): Height {
  const risesAt = sorted([...mountains, ...slopesOf(towns)], 30);
  const townsAt = sorted(towns.map(({ spot }): Item => [spot.x, spot.y, spot.scale]), 16);
  const watersAt = sorted(waterPoints(rivers), 7);
  const dryness = drynessOf(mask);
  return (x, y) => {
    const rises = risesAt(x, y);
    if (rises.length === 0) return 0;
    const [wx, wy] = [x + (noise(x / 13, y / 13) - 0.5) * 15, y + (noise(x / 13 + 40, y / 13 + 40) - 0.5) * 15];
    let sum = 0;
    for (const [mx, my, size] of rises) {
      const t = 1 - ((wx - mx) ** 2 + (wy - my) ** 2) / (size * 2.9) ** 2;
      if (t > 0) sum += (size / 6) ** 1.5 * t * t;
    }
    if (sum <= 0) return 0;
    let rise = (1 - Math.exp(-sum * (0.35 + 1.1 * layered(x / 7, y / 7)))) * smooth(0.5, 1, dryness(x, y));
    for (const [tx, ty, scale] of townsAt(x, y)) rise *= smooth(150, 268, Math.hypot(tx - x, ty - y) / scale);
    let away = 49;
    for (const [rx, ry] of watersAt(x, y)) away = Math.min(away, (rx - x) ** 2 + (ry - y) ** 2);
    return rise * smooth(0.8, 7, Math.sqrt(away));
  };
}
