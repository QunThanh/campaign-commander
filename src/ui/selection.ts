import { friendly, warBetween } from '../core/diplomacy.ts';
import type { GameState } from '../core/state.ts';
import type { SendAction } from '../core/targets.ts';
import type { Draft } from './demand.ts';

/** What the player is looking at and in the middle of doing. */
export interface Selection {
  province: number | null;
  /** Id of an own or allied corps. */
  corps: number | null;
  /** Country whose panel is open. */
  faction: number | null;
  /** An order that still needs its target. */
  action: SendAction | 'merge' | null;
  /** Asking whether to declare war, and which province to attack afterwards. */
  confirmWar: { on: number; attack: number | null } | null;
  /** Demands for peace the player is putting together. */
  draft: Draft | null;
}

export type SelectionEvent =
  | { type: 'picked'; province: number | null; corps: number | null }
  | { type: 'action'; action: Selection['action'] }
  | { type: 'askWar'; on: number; attack: number | null }
  | { type: 'openFaction'; faction: number }
  | { type: 'closeFaction' }
  | { type: 'draft'; draft: Draft | null }
  | { type: 'done' }
  | { type: 'escape' }
  | { type: 'stateChanged'; state: GameState };

export const NOTHING_SELECTED: Selection = { province: null, corps: null, faction: null, action: null, confirmWar: null, draft: null };

function stepBack(selection: Selection): Selection {
  if (selection.confirmWar) return { ...selection, confirmWar: null };
  if (selection.draft) return { ...selection, draft: null };
  if (selection.action) return { ...selection, action: null };
  if (selection.faction !== null) return { ...selection, faction: null };
  return NOTHING_SELECTED;
}

/** Drops everything that no longer exists, and corps that are no longer the player's to look into. Returns the same object when nothing changed. */
function keepValid(selection: Selection, state: GameState): Selection {
  const { faction, action, confirmWar, draft } = selection;
  const corps = state.corps.find(({ id, faction: owner }) => id === selection.corps && friendly(state, owner, state.player));
  const isAlive = (index: number) => state.factions[index]?.alive === true;
  const canAsk = confirmWar !== null && isAlive(confirmWar.on) && !warBetween(state, state.player, confirmWar.on) && (confirmWar.attack === null || corps !== undefined);
  const next: Selection = {
    // A corps that is looked at takes the view along when it marches.
    province: corps ? corps.at : selection.province,
    corps: corps?.id ?? null,
    faction: faction !== null && isAlive(faction) ? faction : null,
    action: corps && !corps.engaged ? action : null,
    confirmWar: canAsk ? confirmWar : null,
    draft: draft && warBetween(state, state.player, draft.from) ? draft : null,
  };
  const isSame = next.province === selection.province && next.corps === selection.corps && next.faction === faction && next.action === action && next.confirmWar === confirmWar
    && next.draft === draft;
  return isSame ? selection : next;
}

export function select(selection: Selection, event: SelectionEvent): Selection {
  switch (event.type) {
    case 'picked': return { ...NOTHING_SELECTED, province: event.province, corps: event.corps };
    case 'action': return { ...selection, action: event.action, confirmWar: null };
    case 'askWar': return { ...selection, confirmWar: { on: event.on, attack: event.attack } };
    case 'openFaction': return { ...selection, faction: event.faction, action: null, confirmWar: null, draft: null };
    case 'closeFaction': return { ...selection, faction: null, confirmWar: null };
    case 'draft': return { ...selection, draft: event.draft, action: null, confirmWar: null };
    case 'done': return { ...selection, action: null, confirmWar: null, draft: null };
    case 'escape': return stepBack(selection);
    case 'stateChanged': return keepValid(selection, event.state);
  }
}
