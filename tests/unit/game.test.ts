import { beforeAll, expect, test, vi } from 'vitest';
import { fsSource } from '../../electron/packFiles.ts';
import { Game, type TurnResult, type TurnRunner } from '../../src/core/game.ts';
import { buildGraph } from '../../src/core/graph.ts';
import { loadBundle } from '../../src/core/packs/bundle.ts';
import { loadCatalog } from '../../src/core/packs/catalog.ts';
import type { PackSource } from '../../src/core/packs/source.ts';
import type { Bundle } from '../../src/core/packs/types.ts';
import { startGame } from '../../src/core/setup.ts';
import type { GameState } from '../../src/core/state.ts';
import { importMockup } from '../helpers/imported.ts';
import { memorySource, tinyPacks } from '../helpers/tinyPacks.ts';
import { shippedRules, testGame } from '../helpers/world.ts';

const load = async (source: PackSource, id: string): Promise<Bundle> => (await loadBundle(source, await loadCatalog(source), id)).bundle as Bundle;
const gameOf = (bundle: Bundle): Game => {
  const world = { bundle, graph: buildGraph(bundle.map), rules: shippedRules() };
  return new Game(world, startGame(world, { player: bundle.campaign.defaultFaction, difficulty: 'normal', seed: 1 }), controlled().run);
};
let tiny: Bundle;
let real: Bundle;
beforeAll(async () => {
  tiny = await load(memorySource(tinyPacks()), 'thu');
  real = await load(fsSource(importMockup()), 'loan-12-su-quan');
});

/** A runner whose answer the test decides on. */
const controlled = () => {
  const calls: GameState[] = [];
  let finish: (result: TurnResult) => void = () => {};
  let fail: (cause: Error) => void = () => {};
  const run: TurnRunner = (state) => {
    calls.push(state);
    return new Promise((resolve, reject) => { finish = resolve; fail = reject; });
  };
  return { run, calls, finish: (result: TurnResult) => finish(result), fail: () => fail(new Error('worker')) };
};
const board = () => testGame({ links: 'a-b b-c', factions: { me: 'a', other: 'b' } });

test('a refused command changes nothing and tells nobody', () => {
  const { w, s } = board();
  const game = new Game(w, s, controlled().run);
  const listener = vi.fn();
  game.subscribe(listener);
  expect(game.dispatch({ type: 'split', corps: 99 })).toBe('noCorps');
  expect(game.state).toBe(s);
  expect([game.revision, listener.mock.calls.length, game.events.length]).toEqual([0, 0, 0]);
});

test('a command makes a new state, moves the revision and adds its events', () => {
  const { w, s, f } = board();
  const before = structuredClone(s);
  const game = new Game(w, s, controlled().run);
  const listener = vi.fn();
  const stop = game.subscribe(listener);
  expect(game.dispatch({ type: 'declareWar', on: f('other') })).toBeNull();
  expect(game.state).not.toBe(s);
  expect(s).toEqual(before);
  expect(game.state.wars).toHaveLength(1);
  expect([game.revision, listener.mock.calls.length]).toEqual([1, 1]);
  expect(game.events).toEqual([{ type: 'warDeclared', by: 0, on: 1, just: false }]);
  stop();
  game.replace(s);
  expect([game.state, game.revision, listener.mock.calls.length, game.events.length]).toEqual([s, 2, 1, 0]);
});

test('the end of a turn replaces the state and the events', async () => {
  const { w, s, f } = board();
  const game = new Game(w, s, async (state) => ({ state: { ...state, turn: state.turn + 1 }, events: [{ type: 'eliminated', faction: 1 }] }));
  game.dispatch({ type: 'declareWar', on: f('other') });
  expect(await game.endTurn()).toBe('done');
  expect(game.state.turn).toBe(2);
  expect(game.events).toEqual([{ type: 'eliminated', faction: 1 }]);
  expect([game.revision, game.isBusy]).toEqual([2, false]);
});

test('while a turn is running, commands and a second turn are ignored', async () => {
  const { w, s, f } = board();
  const { run, calls, finish } = controlled();
  const game = new Game(w, s, run);
  const first = game.endTurn();
  expect(game.isBusy).toBe(true);
  expect(game.dispatch({ type: 'declareWar', on: f('other') })).toBe('busy');
  expect(await game.endTurn()).toBe('busy');
  expect([calls, game.state, game.revision]).toEqual([[s], s, 0]);
  finish({ state: { ...s, turn: 2 }, events: [] });
  expect(await first).toBe('done');
  expect([game.state.turn, game.isBusy]).toEqual([2, false]);
});

test('a turn that cannot be worked out leaves the game as it was, and can be tried again', async () => {
  const { w, s } = board();
  const { run, calls, fail } = controlled();
  const game = new Game(w, s, run);
  const first = game.endTurn();
  fail();
  expect(await first).toBe('failed');
  expect([game.state, game.isBusy, game.revision]).toEqual([s, false, 0]);
  void game.endTurn();
  expect(calls).toHaveLength(2);
});

test('a runner that throws at once is a failed turn too', async () => {
  const { w, s } = board();
  const game = new Game(w, s, () => { throw new Error('no worker'); });
  expect(await game.endTurn()).toBe('failed');
  expect(game.isBusy).toBe(false);
});

test('provinceAt reads across raster tiles', () => {
  const game = gameOf(tiny);
  expect([[5, 5], [15, 5], [5, 15], [15, 15], [9.9, 9.9], [10.1, 10.1]].map(([x, y]) => game.provinceAt(x!, y!, 0))).toEqual([0, 1, 2, 3, 0, 3]);
  expect(game.provinceAt(-3, 5, 0)).toBeNull();
  expect(game.provinceAt(NaN, 5, 0)).toBeNull();
});

test('provinceAt falls back to a centre within reach', () => {
  const game = gameOf(real);
  const index = real.map.provinces.findIndex((p) => p.id === 'van-don');
  const { x, y } = real.map.provinces[index]!;
  expect(game.provinceAt(x, y, 0)).toBeNull();
  expect(game.provinceAt(x + 3, y, 14)).toBe(index);
});

test('provinceAt finds a sea zone only where there is neither land nor the seat of a small island', () => {
  const game = gameOf(real);
  const { provinces, seas } = real.map;
  expect(seas.map(({ x, y }) => game.provinceAt(x, y, 0))).toEqual(seas.map((_, i) => provinces.length + i));
  // Its seat lies outside the code image, above a zone.
  const island = provinces.findIndex((p) => p.id === 'van-don');
  const { x, y } = provinces[island]!;
  expect(game.provinceAt(x, y, 14)).toBe(island);
  expect(game.provinceAt(-400, 3000, 0)).toBeNull();
});
