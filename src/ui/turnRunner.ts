import type { TurnResult, TurnRunner } from '../core/game.ts';
import type { Bundle } from '../core/packs/types.ts';
import type { FromWorker, ToWorker } from '../turnWorker.ts';

/** The part of a Worker that is used, so tests can stand in for it. */
export interface WorkerLike {
  postMessage(message: ToWorker): void;
  terminate(): void;
  onmessage: ((event: { data: FromWorker }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}
interface Waiting { resolve: (result: TurnResult) => void; reject: (cause: Error) => void }

export const spawnTurnWorker = (): WorkerLike => new Worker(new URL('../turnWorker.ts', import.meta.url), { type: 'module' }) as WorkerLike;

/** Plays turns on another thread, so the map stays smooth. After any failure the next turn starts with a fresh worker. */
export function createTurnRunner(bundle: Bundle, spawn: () => WorkerLike): { run: TurnRunner; dispose: () => void } {
  let worker: WorkerLike | null = null;
  let isClosed = false;
  let lastId = 0;
  const waiting = new Map<number, Waiting>();

  const stop = (reason: string) => {
    worker?.terminate();
    worker = null;
    const unanswered = [...waiting.values()];
    waiting.clear();
    for (const { reject } of unanswered) reject(new Error(reason));
  };

  const start = (): WorkerLike => {
    const made = spawn();
    made.onerror = () => stop('the turn worker crashed');
    made.onmessage = ({ data }) => {
      const turn = waiting.get(data.id);
      if (!turn) return;
      if ('error' in data) return stop(data.error);
      waiting.delete(data.id);
      turn.resolve(data.result);
    };
    // A turn needs the graph and the numbers, never the images.
    made.postMessage({ type: 'start', bundle: { ...bundle, rasters: [], outlines: {} } });
    return made;
  };

  const run: TurnRunner = (state) => new Promise((resolve, reject) => {
    if (isClosed) return reject(new Error('the game is closed'));
    const id = ++lastId;
    waiting.set(id, { resolve, reject });
    try {
      worker ??= start();
      worker.postMessage({ type: 'turn', id, state });
    } catch (cause) {
      stop(String(cause));
    }
  });

  const dispose = () => {
    isClosed = true;
    stop('the game is closed');
  };
  return { run, dispose };
}
