import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { fsSource } from '../../electron/packFiles.ts';
import { loadBundle } from '../../src/core/packs/bundle.ts';
import { loadCatalog } from '../../src/core/packs/catalog.ts';
import type { Point } from '../../src/core/packs/types.ts';
import { harbourOf, planInput } from '../../src/render/town/job.ts';
import { landInput, makeHeight, type LandInput, type LandMask } from '../../src/render/town/land.ts';
import { houseCount, MOST_HOUSES, planTown, type PlanInput, type TownPlan } from '../../src/render/town/plan.ts';
import { isInside, townSpot } from '../../src/render/town/spot.ts';

const SIDE = 800;
const border: Point[] = [[-SIDE, -SIDE], [SIDE, -SIDE], [SIDE, SIDE], [-SIDE, SIDE]];
/** A river from west to east south of the town, and a slope in the east. */
const waters = Array.from({ length: 115 }, (_, i): Point => [-SIDE + i * 14, 260]);
const harbour: Point = [-300, -300];
const height = (x: number): number => Math.max(0, Math.min(0.5, (x - 300) / 500));
const input = (change: Partial<PlanInput> = {}): PlanInput => ({ id: 'somewhere', rings: [border], waters, harbour, hasFarm: true, height, ...change });
const gap = (points: readonly Point[], x: number, y: number) => Math.min(...points.map(([px, py]) => Math.hypot(px - x, py - y)));
const middleOf = (quad: readonly Point[]): Point => [quad.reduce((sum, [x]) => sum + x / quad.length, 0), quad.reduce((sum, [, y]) => sum + y / quad.length, 0)];

describe('the plan of a town', () => {
  const plan: TownPlan = planTown(input());

  test('is the same every time, and another one for every province', () => {
    expect(planTown(input())).toEqual(plan);
    expect(planTown(input({ id: 'elsewhere' })).houses).not.toEqual(plan.houses);
  });

  test('no house moves when paddies are built', () => {
    const bare = planTown(input({ hasFarm: false }));
    expect(bare.terraces).toBeNull();
    expect(plan.terraces?.tones.some(({ length }) => length > 0)).toBe(true);
    expect(bare.houses).toEqual(plan.houses);
    expect(bare.trees).toEqual(plan.trees);
  });

  test('everything lies within the border', () => {
    expect(plan.houses.length).toBeGreaterThan(100);
    expect(plan.fields.length).toBeGreaterThan(20);
    for (const { x, y } of [...plan.houses, ...plan.trees]) expect(isInside([border], x, y)).toBe(true);
    for (const { quad } of plan.fields) for (const [x, y] of quad) expect(isInside([border], x, y)).toBe(true);
  });

  test('houses keep off the moat, roads, water, fields and the port', () => {
    const roads = plan.roads.flat();
    expect(plan.roads).toHaveLength(4);
    for (const { x, y } of plan.houses) {
      expect(Math.hypot(x, y)).toBeGreaterThan(130);
      expect(gap(roads, x, y)).toBeGreaterThan(7);
      expect(gap(waters, x, y)).toBeGreaterThan(7);
      expect(gap([harbour], x, y)).toBeGreaterThan(62);
      expect(gap(plan.fields.map(({ quad }) => middleOf(quad)), x, y)).toBeGreaterThan(22);
    }
  });

  test('fields lie on flat land, terraces on the slope', () => {
    for (const { quad } of plan.fields) expect(height(middleOf(quad)[0])).toBeLessThanOrEqual(0.035);
    const { tones = [] } = plan.terraces ?? {};
    for (const codes of tones) for (let i = 0; i < codes.length; i += 3) if (codes[i] !== 2) expect(height(codes[i + 1] ?? 0)).toBeGreaterThan(0.03);
  });

  test('a province without a border has a town all the same', () => {
    expect(() => planTown(input({ rings: [], waters: [], harbour: null }))).not.toThrow();
  });
});

test('how many houses so many people have', () => {
  expect([houseCount(0, 9), houseCount(1, 120_000), houseCount(30_000, 120_000), houseCount(120_000, 120_000)]).toEqual([0, 3, 105, MOST_HOUSES]);
  expect(houseCount(5, 0)).toBe(MOST_HOUSES);
  expect(houseCount(0, 0)).toBe(0);
  expect(MOST_HOUSES).toBe(210);
});

describe('where a town stands', () => {
  test('inside of the border, also where the middle of the province is not', () => {
    const letter: Point[] = [[0, 0], [60, 0], [60, 15], [15, 15], [15, 45], [60, 45], [60, 60], [0, 60]];
    const spot = townSpot([letter], [32, 30]);
    expect(isInside([letter], 32, 30)).toBe(false);
    expect(isInside([letter], spot.x, spot.y)).toBe(true);
    expect(spot.scale).toBeGreaterThanOrEqual(0.0359);
    expect(spot.scale).toBeLessThanOrEqual(0.06);
  });

  test('where there is no border at all, in the middle', () => {
    expect(townSpot([], [3, 4])).toEqual({ x: 3, y: 4, scale: expect.closeTo(0.036) });
  });

  test('a large province has a larger town', () => {
    const square = (side: number): Point[] => [[0, 0], [side, 0], [side, side], [0, side]];
    expect(townSpot([square(100)], [50, 50])).toEqual({ x: 50, y: 50, scale: 0.06 });
    expect(townSpot([square(8)], [4, 4]).scale).toBeCloseTo(0.036);
  });
});

describe('the height of the land', () => {
  const mask = (isLand: (x: number) => boolean): LandMask => {
    const cells = Uint8Array.from({ length: 100 * 100 }, (_, i) => Number(isLand((i % 100) * 2)));
    return { x: 0, y: 0, step: 2, cols: 100, rows: 100, cells };
  };
  const land = (change: Partial<LandInput> = {}): LandInput => ({ mountains: [[100, 100, 8]], rivers: [], towns: [], mask: mask(() => true), ...change });
  const most = (height: (x: number, y: number) => number) => Math.max(...Array.from({ length: 400 }, (_, i) => height(90 + (i % 20), 90 + Math.floor(i / 20))));

  test('rises at a mountain and is flat elsewhere, from 0 to 1', () => {
    const at = makeHeight(land());
    expect(most(at)).toBeGreaterThan(0.3);
    expect(most(at)).toBeLessThanOrEqual(1);
    expect(at(20, 20)).toBe(0);
  });

  test('is flat at sea, at rivers and where a town stands', () => {
    expect(most(makeHeight(land({ mask: mask((x) => x < 60) })))).toBe(0);
    expect(makeHeight(land({ rivers: [{ name: '', width: 1, lines: [[[50, 100], [150, 100]]] }] }))(100, 100)).toBe(0);
    const towns: LandInput['towns'] = [{ id: 'a', terrain: 'plain', spot: { x: 100, y: 100, scale: 0.06 } }];
    expect(makeHeight(land({ towns }))(100, 100)).toBe(0);
  });

  test('a town in the mountains has slopes around it, without a sign on the map', () => {
    const at = (terrain: 'plain' | 'mountain') => makeHeight(land({ mountains: [], towns: [{ id: 'a', terrain, spot: { x: 100, y: 100, scale: 0.04 } }] }));
    const around = (height: (x: number, y: number) => number) => Math.max(...Array.from({ length: 360 }, (_, i) => height(100 + Math.cos(i) * 27, 100 + Math.sin(i) * 27)));
    expect(around(at('plain'))).toBe(0);
    expect(around(at('mountain'))).toBeGreaterThan(0.1);
  });
});

test('the map of the game gets the towns of the draft', { timeout: 60_000 }, async () => {
  const source = fsSource(path.resolve('packs'));
  const catalog = await loadCatalog(source);
  const { bundle } = await loadBundle(source, catalog, [...catalog.packs.campaigns.keys()][0] ?? '');
  if (!bundle) throw new Error('no bundle');
  const land = landInput(bundle);
  const height = makeHeight(land);
  const towns = land.towns.map(({ id, spot }) => {
    const rings = bundle.outlines[id] ?? [];
    expect(isInside(rings, spot.x, spot.y)).toBe(true);
    return { spot, harbour: harbourOf(bundle, rings, spot), plan: planTown(planInput(land.rivers, height, { id, spot, rings, harbour: harbourOf(bundle, rings, spot)?.at ?? null, hasFarm: false })) };
  });
  // As many as in the draft the user has approved, docs/mockups/bon-muc-zoom.
  const fields = towns.reduce((sum, { plan }) => sum + plan.fields.length, 0);
  expect(Math.abs(fields - 2523) / 2523).toBeLessThan(0.02);
  expect(towns.some(({ harbour }) => harbour === null)).toBe(true);
  expect(towns.some(({ harbour }) => harbour !== null)).toBe(true);
});
