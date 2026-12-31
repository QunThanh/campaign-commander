import { FOUNDED } from '../core/founding.ts';
import type { Bundle } from '../core/packs/types.ts';
import type { World } from '../core/rules.ts';
import { fromSave, type SaveProblem } from '../core/save.ts';
import type { GameState } from '../core/state.ts';
import { saves } from './bridge.ts';

/** The two ways to play a campaign: as one of its lords, or with a country of one's own. */
export const MODES = ['campaign', 'founded'] as const;
export type Mode = (typeof MODES)[number];

/** The name of a saved game: each way to play has its own. No id of a pack holds two dashes in a row. */
export const slotOf = (campaign: string, mode: Mode): string => (mode === 'founded' ? `${campaign}--${FOUNDED}` : campaign);
export const modeOf = ({ factions, player }: GameState): Mode => (factions[player]?.id === FOUNDED ? 'founded' : 'campaign');

/** Whether the packs of a campaign have what founding needs. */
export const canFound = ({ balance, flagKit }: Bundle): boolean => balance.founding !== null && flagKit !== null;

/** Why a saved game cannot go on. `unreadable`: the file is there, but the system does not hand it over. */
export type SavedProblem = SaveProblem | 'unreadable';

/** `state` when the saved game can go on, else `problem`. */
export type SavedGame = { state: GameState; problem: null } | { state: null; problem: SavedProblem };

/** `name` of the player's country and `turn` when the saved game can go on, else the reason why not. */
export interface SavedNote { name: string | null; turn: number | null; problem: SavedProblem | null }

/** The saved game of a campaign, or null when there is none. */
export async function readSaved({ bundle }: World, mode: Mode): Promise<SavedGame | null> {
  try {
    const text = await saves.read(slotOf(bundle.manifest.id, mode));
    if (text === null) return null;
    const { state, problem } = fromSave(bundle, text);
    if (!state) return { state: null, problem: problem ?? 'broken' };
    // Going on with it would write over the saved game of the other way to play.
    return modeOf(state) === mode ? { state, problem: null } : { state: null, problem: 'broken' };
  } catch {
    return { state: null, problem: 'unreadable' };
  }
}

/** What the menu says about a saved game. */
export async function noteOf(world: World, mode: Mode): Promise<SavedNote | null> {
  const saved = await readSaved(world, mode);
  if (!saved) return null;
  const { state, problem } = saved;
  return { name: state?.factions[state.player]?.name ?? null, turn: state?.turn ?? null, problem };
}
