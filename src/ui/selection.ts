import { friendly, warBetween } from '../core/diplomacy.ts';
import { holderOf, type GameState } from '../core/state.ts';
import type { SendAction } from '../core/targets.ts';
import type { Draft } from './demand.ts';

/** Lists the player can open beside the map. */
export type ListName = 'army' | 'countries' | 'wars' | 'log';

/** What the player is looking at and in the middle of doing. */
export interface Selection {
  province: number | null;
  /** Ids of corps: one that is the player's own or an ally's, or several that are all its own. */
  corps: readonly number[];
  /** Country whose panel is open. */
  faction: number | null;
  /** Stays open behind the panel of a country, which goes back to it. */
  list: ListName | null;
  /** A page of the panel of a province. */
  page: 'raise' | 'build' | null;
  /** An order that still needs its target. */
  action: SendAction | 'merge' | null;
  /** Asking whether to declare war, and which province to attack afterwards. */
  confirmWar: { on: number; attack: number | null } | null;
  /** Asking whether to send the men of the selected corps home. */
  isDisbanding: boolean;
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
  | { type: 'askDisband' }
  | { type: 'openFaction'; faction: number }
  | { type: 'closeFaction' }
  | { type: 'list'; list: ListName }
  | { type: 'page'; page: Selection['page'] }
  | { type: 'draft'; draft: Draft | null }
  | { type: 'done' }
  | { type: 'escape' }
  | { type: 'stateChanged'; state: GameState };

export const NOTHING_SELECTED: Selection = { province: null, corps: [], faction: null, list: null, page: null, action: null, confirmWar: null, isDisbanding: false, draft: null };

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

/** The list the player sees, if any: other panels go before it. */
export const shownList = ({ list, faction, draft }: Selection): ListName | null => (faction === null && draft === null ? list : null);

function stepBack(selection: Selection): Selection {
  if (selection.confirmWar) return { ...selection, confirmWar: null };
  if (selection.isDisbanding) return { ...selection, isDisbanding: false };
  if (selection.draft) return { ...selection, draft: null };
  if (selection.action) return { ...selection, action: null };
  if (selection.faction !== null) return { ...selection, faction: null };
  if (selection.page) return { ...selection, page: null };
  return NOTHING_SELECTED;
}

/** Drops everything that no longer exists, and corps that are no longer the player's to look into. Returns the same object when nothing changed. */
function keepValid(selection: Selection, state: GameState): Selection {
  const { faction, list, page, action, confirmWar, isDisbanding, draft } = selection;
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
    list,
    page: page && selection.province !== null && holderOf(state, selection.province) === state.player + 1 ? page : null,
    action: corps.some(({ engaged }) => !engaged) ? action : null,
    confirmWar: canAsk ? confirmWar : null,
    isDisbanding: isDisbanding && corps.some(({ faction: owner, engaged }) => owner === state.player && !engaged),
    draft: draft && warBetween(state, state.player, draft.from) ? draft : null,
  };
  const isSame = next.province === selection.province && next.corps === selection.corps && next.faction === faction && next.page === page && next.action === action && next.confirmWar === confirmWar
    && next.isDisbanding === isDisbanding && next.draft === draft;
  return isSame ? selection : next;
}

export function select(selection: Selection, event: SelectionEvent): Selection {
  switch (event.type) {
    case 'picked': return { ...NOTHING_SELECTED, province: event.province, corps: event.corps === null ? [] : [event.corps] };
    case 'boxed': return army(event.state, event.corps);
    case 'toggled': return toggle(selection, event.corps, event.state);
    case 'action': return { ...selection, action: event.action, confirmWar: null, isDisbanding: false };
    case 'askWar': return { ...selection, confirmWar: { on: event.on, attack: event.attack } };
    case 'askDisband': return selection.corps.length === 1 ? { ...selection, action: null, confirmWar: null, isDisbanding: true } : selection;
    case 'openFaction': return { ...selection, faction: event.faction, action: null, confirmWar: null, isDisbanding: false, draft: null };
    case 'closeFaction': return { ...selection, faction: null, confirmWar: null };
    case 'list': return shownList(selection) === event.list ? NOTHING_SELECTED : { ...NOTHING_SELECTED, list: event.list };
    case 'page': return { ...selection, page: event.page };
    case 'draft': return { ...selection, draft: event.draft, action: null, confirmWar: null, isDisbanding: false };
    case 'done': return { ...selection, page: null, action: null, confirmWar: null, isDisbanding: false, draft: null };
    case 'escape': return stepBack(selection);
    case 'stateChanged': return keepValid(selection, event.state);
  }
}
