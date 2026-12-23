import type { TurnResult } from './core/game.ts';
import { buildGraph } from './core/graph.ts';
import type { Bundle } from './core/packs/types.ts';
import { resolveRules, type World } from './core/rules.ts';
import type { GameState } from './core/state.ts';
import { runTurn } from './core/turn.ts';
import { ruleModules } from './ruleModules.ts';

/** The campaign comes once, without its images, then one message per turn. */
export type ToWorker = { type: 'start'; bundle: Bundle } | { type: 'turn'; id: number; state: GameState };
export type FromWorker = { id: number; result: TurnResult } | { id: number; error: string };

interface Scope { onmessage: ((event: { data: ToWorker }) => void) | null; postMessage(message: FromWorker): void }
const scope = globalThis as unknown as Scope;
let world: World | null = null;

function play(state: GameState): TurnResult {
  if (!world) throw new Error('no campaign, or no usable rules');
  return runTurn(world, state);
}

scope.onmessage = ({ data }) => {
  if (data.type === 'start') {
    const { rules } = resolveRules(data.bundle.rulesDirs, ruleModules);
    world = rules ? { bundle: data.bundle, graph: buildGraph(data.bundle.map), rules } : null;
    return;
  }
  const { id, state } = data;
  try {
    scope.postMessage({ id, result: play(state) });
  } catch (cause) {
    scope.postMessage({ id, error: String(cause) });
  }
};
