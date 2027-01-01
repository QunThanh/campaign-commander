// Works out the outlines of the mountains of a map once and writes them into its pack. Usage: npm run make:hills -- <map id>
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fsSource } from '../electron/packFiles.ts';
import { loadBundle } from '../src/core/packs/bundle.ts';
import { loadCatalog } from '../src/core/packs/catalog.ts';
import type { Bundle, Point } from '../src/core/packs/types.ts';
import { landInput, makeHeight } from '../src/render/town/land.ts';

const GAP = 2.5; // units of the map between two points of the grid
const LEVELS = [0.07, 0.36, 0.58, 0.76];
const SMOOTHED = 3; // times, for the land and for the outlines
const SHORTEST = 24; // smaller outlines are left out

interface Grid { x: number; y: number; cols: number; rows: number; heights: Float32Array }
const ROOT = path.resolve(import.meta.dirname, '../packs');

async function bundleWith(mapId: string): Promise<Bundle> {
  const source = fsSource(ROOT);
  const catalog = await loadCatalog(source);
  for (const id of catalog.packs.campaigns.keys()) {
    const { bundle } = await loadBundle(source, catalog, id);
    if (bundle?.campaign.map === mapId) return bundle;
  }
  throw new Error(`Không có chiến dịch nào dùng bản đồ "${mapId}"`);
}

function gridOf(bundle: Bundle): Grid {
  const land = landInput(bundle);
  const height = makeHeight(land);
  const { x, y, step, cols: wide, rows: high } = land.mask;
  const [cols, rows] = [Math.round((wide * step) / GAP) + 1, Math.round((high * step) / GAP) + 1];
  let heights = Float32Array.from({ length: cols * rows }, (_, i) => height(x + (i % cols) * GAP, y + Math.floor(i / cols) * GAP));
  // Smoothed, so that only the large shapes are left. The rim stays flat, which closes every outline.
  for (let pass = 0; pass < SMOOTHED; pass++) {
    const at = (i: number) => heights[i] ?? 0;
    heights = heights.map((_, i) => {
      const [col, row] = [i % cols, Math.floor(i / cols)];
      if (col === 0 || row === 0 || col === cols - 1 || row === rows - 1) return 0;
      return (at(i) * 4 + (at(i - 1) + at(i + 1) + at(i - cols) + at(i + cols)) * 2 + at(i - cols - 1) + at(i - cols + 1) + at(i + cols - 1) + at(i + cols + 1)) / 16;
    });
  }
  return { x, y, cols, rows, heights };
}

/** Each point moves towards its neighbours, which takes off sharp corners. Every second one is enough, as they are rounded when drawn. */
function simplified(loop: Point[]): Point[] {
  let points = loop;
  for (let pass = 0; pass < SMOOTHED; pass++) points = points.map(([x, y], i): Point => {
    const here: Point = [x, y];
    const [a, b] = [points.at(i - 1) ?? here, points[(i + 1) % points.length] ?? here];
    return [(a[0] + b[0]) / 4 + x / 2, (a[1] + b[1]) / 4 + y / 2];
  });
  return points.filter((_, i) => i % 2 === 0 && i < points.length - 1).map(([x, y]): Point => [Number(x.toFixed(1)), Number(y.toFixed(1))]);
}

function loopsAt({ x, y, cols, rows, heights }: Grid, level: number): Point[][] {
  const at = (i: number) => heights[i] ?? 0;
  const next = new Map<string, { to: string; point: Point }>();
  const cut = (i: number, j: number): Point => {
    const t = (level - at(i)) / (at(j) - at(i));
    const [col, row] = [i % cols, Math.floor(i / cols)];
    return [x + (col + ((j % cols) - col) * t) * GAP, y + (row + (Math.floor(j / cols) - row) * t) * GAP];
  };
  const name = ([i, j]: [number, number]) => (i < j ? `${i}/${j}` : `${j}/${i}`);
  for (let row = 0; row < rows - 1; row++) for (let col = 0; col < cols - 1; col++) {
    const first = row * cols + col;
    const corners = [first, first + 1, first + cols + 1, first + cols];
    // Walking around the square, an outline enters where the land falls below the level and leaves where it rises again.
    const ups: [number, number][] = [];
    const downs: [number, number][] = [];
    corners.forEach((from, e) => {
      const to = corners[(e + 1) % 4] ?? from;
      const [isHere, isThere] = [at(from) >= level, at(to) >= level];
      if (isHere && !isThere) downs.push([from, to]);
      if (!isHere && isThere) ups.push([from, to]);
    });
    downs.forEach((down, n) => {
      const up = ups[n];
      if (up) next.set(name(down), { to: name(up), point: cut(...down) });
    });
  }
  const loops: Point[][] = [];
  for (let start = next.keys().next().value; start !== undefined; start = next.keys().next().value) {
    const points: Point[] = [];
    for (let step = next.get(start), key = start; step; step = next.get(key)) {
      next.delete(key);
      points.push(step.point);
      key = step.to;
    }
    const length = points.reduce((sum, [px, py], i) => { const [qx, qy] = points.at(i - 1) ?? [px, py]; return sum + Math.hypot(px - qx, py - qy); }, 0);
    const loop = simplified(points);
    if (length >= SHORTEST && loop.length > 2) loops.push(loop);
  }
  return loops;
}

const mapId = process.argv[2];
if (!mapId) throw new Error('Cách dùng: npm run make:hills -- <mã gói bản đồ>');
const bundle = await bundleWith(mapId);
const grid = gridOf(bundle);
const levels = LEVELS.map((level) => loopsAt(grid, level));
writeFileSync(path.join(ROOT, 'maps', mapId, 'hills.json'), `${JSON.stringify({ levels })}\n`);
console.log(levels.map((loops, i) => `Mức ${LEVELS[i]}: ${loops.length} vòng, ${loops.flat().length} điểm`).join('\n'));
