import { friendly, warBetween } from '../core/diplomacy.ts';
import type { GameState } from '../core/state.ts';
import type { SendAction } from '../core/targets.ts';
import type { Draft } from './demand.ts';

/** What the player is looking at and in the middle of doing. */
export interface Selection {
  province: number | null;
  /** Ids of corps: one that is the player's own or an ally's, or several that are all its own. */
  corps: readonly number[];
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
  /** Everything in a box drawn on the map. */
  | { type: 'boxed'; corps: readonly number[]; state: GameState }
  /** One corps added to the others or taken out. */
  | { type: 'toggled'; corps: number; state: GameState }
  | { type: 'action'; action: Selection['action'] }
  | { type: 'askWar'; on: number; attack: number | null }
  | { type: 'openFaction'; faction: number }
  | { type: 'closeFaction' }
  | { type: 'draft'; draft: Draft | null }
  | { type: 'done' }
  | { type: 'escape' }
  | { type: 'stateChanged'; state: GameState };

export const NOTHING_SELECTED: Selection = { province: null, corps: [], faction: null, action: null, confirmWar: null, draft: null };

/** Only the player's own corps can be selected together. One alone shows where it stands. */
function army(state: GameState, ids: readonly number[]): Selection {
  const corps = state.corps.filter(({ id, faction }) => ids.includes(id) && faction === state.player);
  return { ...NOTHING_SELECTED, province: corps.length === 1 ? (corps[0]?.at ?? null) : null, corps: corps.map(({ id }) => id) };
}

function toggle(selection: Selection, id: number, state: GameState): Selection {
  if (!state.corps.some((corps) => corps.id === id && corps.faction === state.player)) return selection;
  const others = selection.corps.filter((other) => other !== id);
  return army(state, others.length < selection.corps.length ? others : [...others, id]);
}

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
  const isGroup = selection.corps.length > 1;
  const corps = state.corps.filter(({ id, faction: owner }) => selection.corps.includes(id) && (isGroup ? owner === state.player : friendly(state, owner, state.player)));
  const isUnchanged = corps.length === selection.corps.length;
  const isAlive = (index: number) => state.factions[index]?.alive === true;
  const canAsk = confirmWar !== null && isAlive(confirmWar.on) && !warBetween(state, state.player, confirmWar.on) && (confirmWar.attack === null || corps.length > 0);
  const next: Selection = {
    // A corps that is looked at takes the view along when it marches.
    province: corps.length === 1 ? (corps[0]?.at ?? null) : selection.province,
    corps: isUnchanged ? selection.corps : corps.map(({ id }) => id),
    faction: faction !== null && isAlive(faction) ? faction : null,
    action: corps.some(({ engaged }) => !engaged) ? action : null,
    confirmWar: canAsk ? confirmWar : null,
    draft: draft && warBetween(state, state.player, draft.from) ? draft : null,
  };
  const isSame = next.province === selection.province && next.corps === selection.corps && next.faction === faction && next.action === action && next.confirmWar === confirmWar
    && next.draft === draft;
  return isSame ? selection : next;
}

export function select(selection: Selection, event: SelectionEvent): Selection {
  switch (event.type) {
    case 'picked': return { ...NOTHING_SELECTED, province: event.province, corps: event.corps === null ? [] : [event.corps] };
    case 'boxed': return army(event.state, event.corps);
    case 'toggled': return toggle(selection, event.corps, event.state);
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
