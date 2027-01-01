import { beforeAll, describe, expect, test } from 'vitest';
import { loadBundle } from '../../src/core/packs/bundle.ts';
import { loadCatalog } from '../../src/core/packs/catalog.ts';
import type { Bundle } from '../../src/core/packs/types.ts';
import type { World } from '../../src/core/rules.ts';
import { startGame } from '../../src/core/setup.ts';
import type { GameState } from '../../src/core/state.ts';
import { toWorld, type View } from '../../src/core/view.ts';
import { countryNames, provinceNames, type Spot } from '../../src/render/farNames.ts';
import type { Taken } from '../../src/render/labels.ts';
import { realWorlds, SU_CHEP } from '../helpers/realWorld.ts';
import { memorySource, tinyPacks } from '../helpers/tinyPacks.ts';

const widthOf = (text: string, size: number) => text.length * size * 0.45;
const sizeOf = (spot: Spot): Taken => ({ x: spot.x, y: spot.y, w: Math.max(...spot.lines.map((line) => widthOf(line, spot.size))), h: spot.size * spot.lines.length });
const overlap = (a: Taken, b: Taken) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;
const expectFree = (spots: Spot[], taken: Taken[] = []) => {
  const boxes = spots.map(sizeOf);
  boxes.forEach((box, i) => expect([...boxes.slice(i + 1), ...taken].some((other) => overlap(box, other))).toBe(false));
};

describe('on the map of the game', () => {
  let world: World;
  let state: GameState;
  const view: View = { x: 450, y: 350, k: 0.95, w: 900, h: 700 };
  beforeAll(async () => {
    world = (await realWorlds())[SU_CHEP]!;
    state = startGame(world, { player: 'dinh-bo-linh', difficulty: 'normal', seed: 3 });
  });
  const dots = (): Taken[] => world.bundle.map.provinces.filter((_, i) => i % 3 === 0).map(({ x, y }) => ({ x: (x - view.x) * view.k, y: (y - view.y) * view.k - 7, w: 9, h: 9 }));

  test('names of countries cover neither each other nor what is there', () => {
    const spots = countryNames(world.bundle, state, view, widthOf, dots());
    expect(spots.length).toBeGreaterThan(5);
    expectFree(spots, dots());
  });

  test('names of provinces neither', () => {
    const near = { ...view, k: 1.6 };
    const taken = [{ x: 300, y: 300, w: 120, h: 80 }];
    const spots = provinceNames(world.bundle, state, near, widthOf, taken);
    expect(spots.length).toBeGreaterThan(15);
    expectFree(spots, taken);
  });
});

describe('on a small map', () => {
  let bundle: Bundle;
  let state: GameState;
  /** Red has the two squares at the top, blue the one at the bottom right. Long names are made by the tests. */
  const view: View = { x: 0, y: 0, k: 20, w: 400, h: 400 };
  beforeAll(async () => {
    const source = memorySource(tinyPacks());
    bundle = (await loadBundle(source, await loadCatalog(source), 'thu')).bundle!;
  });
  const stateWith = (change: Partial<GameState> = {}, names = ['Đỏ', 'Xanh']): GameState =>
    ({ owner: [1, 1, 0, 2], occupier: [0, 0, 0, 0], factions: names.map((name) => ({ name, alive: true, capital: 0 })), ...change }) as unknown as GameState;

  test('a name lies over the middle of the land of its country', () => {
    state = stateWith();
    const spots = countryNames(bundle, state, view, widthOf, []);
    expect(spots.map(({ text, x, y }) => [text, x, y])).toEqual([['Đỏ', 200, 100], ['Xanh', 300, 300]]);
  });

  test('wherever it lies, all of it is over land of its own', () => {
    state = stateWith({ owner: [1, 2, 2, 1] });
    const spots = countryNames(bundle, state, view, widthOf, []);
    expect(spots).toHaveLength(2);
    for (const spot of spots) {
      const { x, y, w, h } = sizeOf(spot);
      const own = spot.text === 'Đỏ' ? 1 : 2;
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]] as const) {
        const [wx, wy] = toWorld(view, x + (dx * w) / 2, y + (dy * h) / 2);
        expect(state.owner[Math.floor(wy / 10) * 2 + Math.floor(wx / 10)]).toBe(own);
      }
    }
  });

  test('without room it is left out', () => {
    state = stateWith({}, ['Một cái tên rất là dài mà không có chỗ nào ở trên đời này chứa nổi', 'Xanh']);
    expect(countryNames(bundle, state, { ...view, k: 6 }, widthOf, []).map(({ text }) => text)).toEqual(['Xanh']);
    expect(countryNames(bundle, stateWith(), view, widthOf, [{ x: 200, y: 200, w: 400, h: 400 }])).toEqual([]);
  });

  test('a country without land has no name, and land taken in a war carries that of the one who holds it', () => {
    expect(countryNames(bundle, stateWith({ owner: [1, 1, 0, 0] }), view, widthOf, []).map(({ text }) => text)).toEqual(['Đỏ']);
    expect(countryNames(bundle, stateWith({ occupier: [0, 0, 0, 1] }), view, widthOf, []).map(({ text }) => text)).toEqual(['Đỏ']);
  });

  test('a small name of more than two words has its last word in a line of its own', () => {
    const long = stateWith({}, ['Ngô Nhật Khánh', 'Lý Khuê']);
    const at = (k: number) => countryNames(bundle, long, { ...view, k }, widthOf, []).map(({ lines, size }) => [lines, size < 17]);
    expect(at(6)).toEqual([[['Ngô Nhật', 'Khánh'], true], [['Lý Khuê'], true]]);
    expect(at(20)[0]).toEqual([['Ngô Nhật Khánh'], false]);
  });
});
