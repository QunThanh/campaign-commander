import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TownPlan } from '../../src/render/town/plan.ts';
import { TownPlanner, type TownWorkerLike } from '../../src/render/town/planner.ts';
import type { FromTownWorker, ToTownWorker } from '../../src/townWorker.ts';
import { testGame } from '../helpers/world.ts';

class FakePath { moveTo() {} lineTo() {} closePath() {} }
class FakeWorker implements TownWorkerLike {
  readonly asked: Extract<ToTownWorker, { type: 'plan' }>[] = [];
  isOver = false;
  onmessage: TownWorkerLike['onmessage'] = null;
  onerror: TownWorkerLike['onerror'] = null;
  postMessage(message: ToTownWorker) { if (message.type === 'plan') this.asked.push(message); }
  terminate() { this.isOver = true; }
  send(message: FromTownWorker) { this.onmessage?.({ data: message }); }
}
const planOf = (hasFarm: boolean): TownPlan => ({ bends: [], roads: [], houses: [], trees: [], granary: null, fields: [], terraces: hasFarm ? { tones: [new Float32Array([0, 1, 1, 1, 2, 2])], banks: new Float32Array(), cross: new Float32Array() } : null, hasFarm });

let workers: FakeWorker[] = [];
const ready: number[] = [];
const settle = () => vi.advanceTimersByTimeAsync(100);
const make = () => {
  const { bundle } = testGame({ links: 'a-b b-c c-d', factions: { me: 'a' } }).w;
  return new TownPlanner(bundle, () => { const made = new FakeWorker(); workers.push(made); return made; }, (province) => ready.push(province));
};
const last = () => workers.at(-1)!;
const answer = async () => {
  const { id, hasFarm } = last().asked.at(-1)!;
  last().send({ id, plan: planOf(hasFarm) });
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Path2D', FakePath);
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 16));
  workers = [];
  ready.length = 0;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('planning towns on another thread', () => {
  test('places are found ahead of time, for as long as there is some', () => {
    const planner = make();
    let turns = 2;
    expect(planner.prepare(() => turns-- > 0)).toBe(true);
    expect(planner.prepare(() => true)).toBe(false);
    const closed = make();
    closed.dispose();
    expect(closed.prepare(() => true)).toBe(false);
  });

  test('one at a time, and towns without a plan before those that lack only their paddies', async () => {
    const planner = make();
    planner.beginFrame();
    expect(planner.planOf(0, true)).toBeNull();
    expect(planner.planOf(1, false)).toBeNull();
    expect(last().asked.map(({ province, hasFarm }) => [province, hasFarm])).toEqual([[0, false]]);
    await answer();
    expect(ready).toEqual([0]);
    planner.beginFrame();
    planner.planOf(0, true);
    planner.planOf(1, false);
    expect(last().asked.map(({ province, hasFarm }) => [province, hasFarm])).toEqual([[0, false], [1, false]]);
    await answer();
    expect(last().asked.at(-1)).toMatchObject({ province: 0, hasFarm: true });
    expect(workers).toHaveLength(1);
  });

  test('while paddies are worked out the town stays as it is', async () => {
    const planner = make();
    planner.planOf(0, true);
    await answer();
    expect(planner.planOf(0, true)).toMatchObject({ hasFarm: false, terraces: null });
    await answer();
    expect(planner.planOf(0, true)?.hasFarm).toBe(true);
    expect(planner.planOf(0, false)?.hasFarm).toBe(true);
  });

  test('what is no longer seen is not worked out', async () => {
    const planner = make();
    planner.beginFrame();
    planner.planOf(0, false);
    planner.planOf(1, false);
    planner.beginFrame();
    planner.planOf(2, false);
    await answer();
    expect(last().asked.map(({ province }) => province)).toEqual([0, 2]);
  });

  test('a worker that fails is replaced, and a town that fails twice is left alone', async () => {
    const planner = make();
    planner.planOf(0, false);
    last().onerror?.('broken');
    expect(workers[0]?.isOver).toBe(true);
    expect(planner.planOf(0, false)).toBeNull();
    expect(workers).toHaveLength(2);
    last().send({ id: last().asked.at(-1)!.id, error: 'no' });
    planner.beginFrame();
    expect(planner.planOf(0, false)).toBeNull();
    expect(workers).toHaveLength(2);
    expect(planner.planOf(1, false)).toBeNull();
    expect(last().asked.at(-1)?.province).toBe(1);
  });

  test('a worker that cannot be made breaks nothing', () => {
    const { bundle } = testGame({ links: 'a-b', factions: { me: 'a' } }).w;
    const planner = new TownPlanner(bundle, () => { throw new Error('no workers'); }, () => {});
    expect(planner.planOf(0, false)).toBeNull();
    expect(planner.planOf(0, false)).toBeNull();
  });

  test('an answer that comes after the end is dropped', async () => {
    const planner = make();
    planner.planOf(0, false);
    const worker = last();
    planner.dispose();
    worker.send({ id: worker.asked[0]!.id, plan: planOf(false) });
    await settle();
    expect(ready).toEqual([]);
    expect(worker.isOver).toBe(true);
    expect(planner.planOf(0, false)).toBeNull();
    expect(workers).toHaveLength(1);
  });
});
