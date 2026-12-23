import type { World } from '../core/rules.ts';
import { fromSave, type SaveProblem } from '../core/save.ts';
import type { GameState } from '../core/state.ts';
import { saves } from './bridge.ts';

/** Why a saved game cannot go on. `unreadable`: the file is there, but the system does not hand it over. */
export type SavedProblem = SaveProblem | 'unreadable';

/** `state` when the saved game can go on, else `problem`. */
export type SavedGame = { state: GameState; problem: null } | { state: null; problem: SavedProblem };

/** `turn` when the saved game can go on, else the reason why not. */
export interface SavedNote { turn: number | null; problem: SavedProblem | null }

/** The saved game of a campaign, or null when there is none. */
export async function readSaved({ bundle }: World): Promise<SavedGame | null> {
  try {
    const text = await saves.read(bundle.manifest.id);
    if (text === null) return null;
    const { state, problem } = fromSave(bundle, text);
    return state ? { state, problem: null } : { state: null, problem: problem ?? 'broken' };
  } catch {
    return { state: null, problem: 'unreadable' };
  }
}
