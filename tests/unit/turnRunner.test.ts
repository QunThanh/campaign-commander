import { expect, test, vi } from 'vitest';
import type { FromWorker, ToWorker } from '../../src/turnWorker.ts';
import { createTurnRunner, type WorkerLike } from '../../src/ui/turnRunner.ts';
import { testGame } from '../helpers/world.ts';

class FakeWorker implements WorkerLike {
  readonly sent: ToWorker[] = [];
  onmessage: WorkerLike['onmessage'] = null;
  onerror: WorkerLike['onerror'] = null;
  readonly terminate = vi.fn();
  postMessage(message: ToWorker): void { this.sent.push(message); }
  answer(data: FromWorker): void { this.onmessage?.({ data }); }
}

const setup = () => {
  const { w, s } = testGame({ links: 'a-b', factions: { me: 'a' } });
  w.bundle.outlines = { a: [[[0, 0], [1, 1]]] };
  w.bundle.rasters = [{ tile: {} as never, data: new Uint16Array(4) }];
  const workers: FakeWorker[] = [];
  const runner = createTurnRunner(w.bundle, () => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  return { ...runner, s, workers, bundle: w.bundle };
};
/** Settles after everything already waiting in the queue, so a promise that is still open shows as 'open'. */
const stateOf = (promise: Promise<unknown>) => Promise.race([promise.then(() => 'done', () => 'failed'), new Promise((done) => setTimeout(() => done('open')))]);

test('the worker first gets the campaign without its images, then the turn', async () => {
  const { run, s, workers, bundle } = setup();
  const turn = run(s);
  expect(workers[0]?.sent).toEqual([{ type: 'start', bundle: { ...bundle, rasters: [], outlines: {} } }, { type: 'turn', id: 1, state: s }]);
  const result = { state: { ...s, turn: 2 }, events: [] };
  workers[0]?.answer({ id: 1, result });
  expect(await turn).toBe(result);
  void run(result.state);
  expect(workers).toHaveLength(1);
  expect(workers[0]?.sent.at(-1)).toEqual({ type: 'turn', id: 2, state: result.state });
});

test('an answer to another question is ignored', async () => {
  const { run, s, workers } = setup();
  const turn = run(s);
  workers[0]?.answer({ id: 7, result: { state: s, events: [] } });
  expect(await stateOf(turn)).toBe('open');
});

test.each([
  ['an error in the turn', (worker: FakeWorker) => worker.answer({ id: 1, error: 'broken' })],
  ['a crash of the worker', (worker: FakeWorker) => worker.onerror?.({})],
])('%s fails the turn, and the next one gets a new worker', async (_, breakIt) => {
  const { run, s, workers } = setup();
  const turn = run(s);
  breakIt(workers[0]!);
  await expect(turn).rejects.toThrow();
  expect(workers[0]?.terminate).toHaveBeenCalledOnce();
  const next = run(s);
  expect(workers).toHaveLength(2);
  expect(workers[1]?.sent.map(({ type }) => type)).toEqual(['start', 'turn']);
  workers[1]?.answer({ id: 2, result: { state: s, events: [] } });
  expect(await stateOf(next)).toBe('done');
});

test('closing the game stops the worker and the turn it was working on', async () => {
  const { run, dispose, s, workers } = setup();
  const turn = run(s);
  dispose();
  await expect(turn).rejects.toThrow();
  expect(workers[0]?.terminate).toHaveBeenCalledOnce();
  await expect(run(s)).rejects.toThrow();
  expect(workers).toHaveLength(1);
});
