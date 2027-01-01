import type { Point } from '../../core/packs/types.ts';
import { hash, noise, type Height } from './land.ts';
import { isInside } from './spot.ts';

/** All coordinates are lengths of the town: its wall lies 100 of them out, and (0, 0) is its middle. */
export interface PlanInput { id: string; rings: Point[][]; waters: Point[]; harbour: Point | null; hasFarm: boolean; height: Height }
export interface House { x: number; y: number; angle: number; w: number; h: number; tone: number; hasWing: boolean }
export interface Tree { x: number; y: number; r: number }
export interface Field { quad: Point[]; tone: number; turn: boolean; isLight: boolean }
/** Lines as [kind, x, y] each: 0 moves, 1 draws, 2 closes. Numbers can go from one thread to another, a Path2D cannot. */
export type Lines = Float32Array;
export interface Terraces { tones: Lines[]; banks: Lines; cross: Lines }
export interface TownPlan {
  bends: number[]; roads: Point[][]; houses: House[]; trees: Tree[];
  granary: { x: number; y: number; angle: number } | null;
  fields: Field[];
  /** Null until paddies are wanted, as they take longest, and where there is no slope for them. */
  terraces: Terraces | null;
  hasFarm: boolean;
}

export const MOST_HOUSES = 210;
export const CORNERS = 12;
const TAU = Math.PI * 2;
export const GATES: readonly number[] = [0, 1, 2, 3].map((i) => (i * TAU) / 4);

const PLANTED = 0.25; // share of the land fit for rice that is planted
const FLAT = 0.035; // land rising more than this carries terraces
const STEEP = 0.6; // and more than this nothing
const STEPS = 16; // terraces from the foot of a mountain to its top
const TONES = 4;
const HOUSE_TRIES = 26_000;

/** Dice that always fall the same way for the same text. */
export function seeded(text: string): () => number {
  let seed = [...text].reduce((sum, letter) => Math.imul(sum ^ letter.charCodeAt(0), 16777619), 2166136261) >>> 0;
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const houseCount = (people: number, most: number): number => (people <= 0 ? 0 : Math.max(3, Math.round(MOST_HOUSES * Math.sqrt(Math.min(1, people / Math.max(1, most))))));

/** How far out each corner of the wall lies. The two beside a gate go together, so that gates stay straight. */
function bentBy(random: () => number): number[] {
  const sides = Array.from({ length: 4 }, () => 0.99 + random() * 0.07);
  return Array.from({ length: CORNERS }, (_, i) => (i % 3 === 1 ? 1.03 + random() * 0.1 : sides[Math.floor(((i + 1) % CORNERS) / 3)] ?? 1));
}

const angleOf = (x: number, y: number): number => (Math.atan2(y, x) + TAU) % TAU;

// ---------- Terraces ----------
/** Cuts a polygon where value `n` of its points passes `limit`, and keeps the side above it, or below for `side` -1. */
function cutAt(points: number[][], n: number, limit: number, side: 1 | -1): number[][] {
  const over = (one: readonly number[]) => ((one[n] ?? 0) - limit) * side;
  if (points.every((one) => over(one) >= 0)) return points;
  if (points.every((one) => over(one) < 0)) return [];
  return points.flatMap((from, i) => {
    const to = points[(i + 1) % points.length] ?? from;
    const [a, b] = [over(from), over(to)];
    const kept = a >= 0 ? [from] : [];
    if ((a >= 0) === (b >= 0)) return kept;
    const t = a / (a - b);
    return [...kept, from.map((value, k) => value + ((to[k] ?? 0) - value) * t)];
  });
}

class LineList {
  private readonly codes: number[] = [];
  polygon(points: readonly (readonly number[])[]): void {
    points.forEach(([x = 0, y = 0], i) => this.codes.push(i === 0 ? 0 : 1, x, y));
    this.codes.push(2, 0, 0);
  }
  /** Nothing when `ends` are not exactly two. */
  line(ends: readonly (readonly number[])[]): void {
    if (ends.length !== 2) return;
    ends.forEach(([x = 0, y = 0], i) => this.codes.push(i, x, y));
  }
  done(): Lines { return Float32Array.from(this.codes); }
}

/** Paddies in steps along the slope, each as wide as the ground is steep there. `wanted` above 0: may be planted. */
function terracesOf(wanted: Height, height: Height): Terraces | null {
  const GRID = 10;
  const reach = Math.floor(700 / GRID);
  const values = new Map<number, number[]>();
  // x, y, height, whether wanted, and how far around the town, which parts the steps into plots
  const pointAt = (col: number, row: number): number[] => {
    const key = (col + 200) * 1000 + row + 200;
    const known = values.get(key);
    if (known) return known;
    const [x, y] = [col * GRID, row * GRID];
    const rise = Math.hypot(x, y) < 720 ? height(x, y) : 0;
    const made = [x, y, rise, rise > FLAT * 0.5 ? wanted(x, y) : -1, Math.atan2(y, x) * 4 + noise(x / 60, y / 60) * 1.5];
    values.set(key, made);
    return made;
  };
  const tones = Array.from({ length: TONES }, () => new LineList());
  const [banks, cross] = [new LineList(), new LineList()];
  let isEmpty = true;
  const plant = (planted: number[][], step: number): void => {
    const band = cutAt(cutAt(planted, 2, step / STEPS, 1), 2, (step + 1) / STEPS, -1);
    if (band.length < 3) return;
    banks.line(band.filter((one) => Math.abs((one[2] ?? 0) * STEPS - step) < 1e-6));
    // Cross banks part each step into plots, at other places than on the step below.
    const along = band.map((one) => (one[4] ?? 0) + hash(step, 5));
    const [first, last] = [Math.floor(Math.min(...along)), Math.floor(Math.max(...along))];
    const isSplit = Math.max(...along) - Math.min(...along) < 4;
    const shifted = band.map(([x = 0, y = 0], i) => [x, y, along[i] ?? 0]);
    for (let plot = first; plot <= (isSplit ? last : first); plot++) {
      const piece = isSplit ? cutAt(cutAt(shifted, 2, plot, 1), 2, plot + 1, -1) : shifted;
      if (piece.length < 3) continue;
      tones[Math.floor(hash(step, plot + 100) * TONES)]?.polygon(piece);
      if (isSplit) cross.line(piece.filter((one) => Math.abs((one[2] ?? 0) - plot) < 1e-6));
    }
  };
  for (let row = -reach; row < reach; row++) for (let col = -reach; col < reach; col++) {
    const [a, b, d, e] = [pointAt(col, row), pointAt(col + 1, row), pointAt(col + 1, row + 1), pointAt(col, row + 1)];
    if ([a, b, d, e].every((one) => (one[3] ?? 0) <= 0)) continue;
    for (const corners of [[a, b, d], [a, d, e]]) {
      const planted = cutAt(cutAt(cutAt(corners, 3, 0, 1), 2, FLAT, 1), 2, STEEP, -1);
      if (planted.length < 3) continue;
      isEmpty = false;
      const rises = planted.map((one) => one[2] ?? 0);
      for (let step = Math.floor(Math.min(...rises) * STEPS); step <= Math.floor(Math.max(...rises) * STEPS); step++) plant(planted, step);
    }
  }
  return isEmpty ? null : { tones: tones.map((one) => one.done()), banks: banks.done(), cross: cross.done() };
}

// ---------- The whole town ----------
/** Places everything once per province, from its id alone, so that nothing jumps about. The order of the dice is part of the look: do not change it. */
export function planTown({ id, rings, waters, harbour, hasFarm, height }: PlanInput): TownPlan {
  const random = seeded(id);
  const bends = bentBy(random);
  const isFree = (x: number, y: number, room: number): boolean => [[0, 0], [room, 0], [-room, 0], [0, room], [0, -room]].every(([dx = 0, dy = 0]) => isInside(rings, x + dx, y + dy));
  const roads = GATES.map((angle) => {
    const points: Point[] = [];
    let [x, y, turn] = [Math.cos(angle) * 95, Math.sin(angle) * 95, angle];
    for (let step = 0; step < 60; step++) {
      points.push([x, y]);
      turn = angle + (turn - angle) * 0.9 + (random() - 0.5) * 0.34;
      x += Math.cos(turn) * 14;
      y += Math.sin(turn) * 14;
      if (!isInside(rings, x, y)) break;
    }
    return points;
  });
  const roadPoints = roads.flat();
  const isClear = (x: number, y: number, away: number): boolean => roadPoints.every(([rx, ry]) => Math.hypot(rx - x, ry - y) > away) && waters.every(([rx, ry]) => Math.hypot(rx - x, ry - y) > away)
    && (!harbour || Math.hypot(harbour[0] - x, harbour[1] - y) > away + 62);
  const gapAt = (x: number, y: number): number => {
    let least = 1e9;
    for (const points of [roadPoints, waters]) for (const [rx, ry] of points) least = Math.min(least, (rx - x) ** 2 + (ry - y) ** 2);
    return Math.sqrt(least);
  };

  // The place for the granary is kept free also while there are no paddies, so that no house has to go.
  let granary: TownPlan['granary'] = null;
  for (let i = 0; i < 400 && !granary; i++) {
    const [angle, away] = [random() * TAU, 205 + i * 0.35 + random() * 30];
    const [x, y] = [Math.cos(angle) * away, Math.sin(angle) * away];
    if (isFree(x, y, 22) && isClear(x, y, 24) && height(x, y) < 0.02) granary = { x, y, angle: (random() - 0.5) * 0.5 };
  }
  const isAtGranary = (x: number, y: number, away: number): boolean => granary !== null && Math.hypot(granary.x - x, granary.y - y) < away;

  // Fields lie side by side in a net that is bent a little. Patches of it stay empty.
  const CELL = 34;
  const HALF = 22;
  const lean = random() * 0.8 - 0.4;
  const waves: Point = [random() * TAU, random() * TAU];
  const patches = random() * TAU;
  const knotAt = new Map<string, Point>();
  const knot = (col: number, row: number): Point => {
    const key = `${col}/${row}`;
    const known = knotAt.get(key);
    if (known) return known;
    const [x, y] = [col * CELL + Math.sin(row * 0.5 + waves[0]) * 15 + (random() - 0.5) * 11, row * CELL + Math.sin(col * 0.45 + waves[1]) * 15 + (random() - 0.5) * 11];
    const made: Point = [x * Math.cos(lean) - y * Math.sin(lean), x * Math.sin(lean) + y * Math.cos(lean)];
    knotAt.set(key, made);
    return made;
  };
  /** Above 0 there are fields, below the land lies open. */
  const patchAt = (x: number, y: number): number => {
    const [u, v] = [(x * Math.cos(lean) + y * Math.sin(lean)) / CELL, (y * Math.cos(lean) - x * Math.sin(lean)) / CELL];
    return Math.sin(u * 0.62 + patches) + Math.cos(v * 0.55 + waves[0]) + 0.75 - Math.max(0, Math.hypot(x, y) - 430) / 190;
  };
  const found: (Field & { x: number; y: number })[] = [];
  for (let row = -HALF; row < HALF; row++) for (let col = -HALF; col < HALF; col++) {
    const quad = [knot(col, row), knot(col + 1, row), knot(col + 1, row + 1), knot(col, row + 1)];
    const [x, y] = quad.reduce<Point>(([sx, sy], [px, py]) => [sx + px / 4, sy + py / 4], [0, 0]);
    const away = Math.hypot(x, y);
    if (away < 205 || away > 700 || patchAt(x, y) + (random() - 0.5) * 0.3 < 0) continue;
    if (isAtGranary(x, y, 32) || !isClear(x, y, 21) || height(x, y) > FLAT || !quad.every(([px, py]) => isInside(rings, px, py))) continue;
    found.push({ x, y, quad, tone: random(), turn: random() < 0.5, isLight: random() >= 0.5 });
  }
  // Only the best part is planted: whole patches stay, those near the town first.
  const worth = (x: number, y: number): number => patchAt(x, y) - Math.hypot(x, y) / 220;
  found.sort((a, b) => worth(b.x, b.y) - worth(a.x, a.y));
  found.length = Math.ceil(found.length * PLANTED);

  const plantSlopes = (): Terraces | null => {
    const slopes: number[] = [];
    for (let y = -680; y < 690; y += 20) for (let x = -680; x < 690; x += 20) {
      const away = Math.hypot(x, y);
      if (away < 165 || away > 690 || patchAt(x, y) + 0.35 < 0) continue;
      const rise = height(x, y);
      if (rise > FLAT && rise < STEEP) slopes.push(worth(x, y));
    }
    const least = slopes.sort((a, b) => a - b)[Math.floor(slopes.length * (1 - PLANTED))] ?? 0;
    return terracesOf((x, y) => {
      const open = Math.min(patchAt(x, y) + 0.35, worth(x, y) - least, (Math.hypot(x, y) - 165) / 20, (690 - Math.hypot(x, y)) / 20);
      return open <= 0 ? open : Math.min(open, (gapAt(x, y) - 12) / 12);
    }, height);
  };
  const terraces = hasFarm ? plantSlopes() : null;

  const spots: (House & { order: number; isTree: boolean })[] = [];
  const hamlets = Array.from({ length: 9 }, (): Point => { const [angle, away] = [random() * TAU, 230 + random() * 190]; return [Math.cos(angle) * away, Math.sin(angle) * away]; });
  for (let i = 0; i < HOUSE_TRIES && spots.length < MOST_HOUSES * 1.18; i++) {
    const isHamlet = random() < 0.2;
    const [angle, near] = [random() * TAU, -Math.log(1 - random() * 0.985)];
    const [hx, hy] = (isHamlet ? hamlets[Math.floor(random() * hamlets.length)] : null) ?? [0, 0];
    const reach = isHamlet ? near * 24 : 139 + near * 56;
    const [x, y] = [hx + Math.cos(angle) * reach, hy + Math.sin(angle) * reach];
    const away = Math.hypot(x, y);
    const bend = Math.max(...[-0.5, 0.5].map((side) => bends[(Math.floor((angleOf(x, y) / TAU) * CORNERS + side) + CORNERS) % CORNERS] ?? 1));
    // What is quick to tell comes first.
    if (away < 136 * bend || isAtGranary(x, y, 27) || spots.some((one) => Math.hypot(one.x - x, one.y - y) < 9.2) || found.some((one) => Math.hypot(one.x - x, one.y - y) < 23)) continue;
    if (!isClear(x, y, 7.5) || height(x, y) > 0.05 || !isFree(x, y, 7)) continue;
    // Houses face the road next to them, more or less.
    const road = roadPoints.reduce((best, [rx, ry]) => { const gap = Math.hypot(rx - x, ry - y); return gap < best.gap ? { gap, x: rx, y: ry } : best; }, { gap: 1e9, x: 0, y: 0 });
    const facing = road.gap < 60 ? Math.atan2(road.y - y, road.x - x) : Math.atan2(y, x);
    spots.push({ x, y, order: away + random() * 80, angle: facing + (random() - 0.5) * 0.7 + (random() < 0.3 ? Math.PI / 2 : 0), w: 5.4 + random() * 3.6, h: 4 + random() * 1.4, tone: random(), hasWing: random() < 0.28, isTree: random() < 0.13 });
  }
  spots.sort((a, b) => a.order - b.order);
  return {
    bends, roads, granary, terraces, hasFarm,
    fields: found.map(({ quad, tone, turn, isLight }) => ({ quad, tone, turn, isLight })),
    houses: spots.filter(({ isTree }) => !isTree).slice(0, MOST_HOUSES).map(({ order: _order, isTree: _isTree, ...house }) => house),
    trees: spots.filter(({ isTree }) => isTree).map(({ x, y, w }) => ({ x, y, r: w * 0.56 })),
  };
}
