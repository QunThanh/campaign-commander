import { annexProblem } from '../core/annex.ts';
import { realmProblem, type RealmAct } from '../core/commands.ts';
import { allied, friendly, warBetween } from '../core/diplomacy.ts';
import { isHome } from '../core/recruit.ts';
import { holderOf, isSea, type GameState } from '../core/state.ts';
import type { World } from '../core/rules.ts';
import type { SendAction } from '../core/targets.ts';
import type { MapMode } from '../render/tints.ts';
import { isOnTable, type Draft, type TermsDraft } from './demand.ts';
import { frontId, ownWars } from './fronts.ts';

/** Provinces of a country the player is about to ask for. */
export interface AnnexDraft { of: number; provinces: readonly number[] }

/** Lists the player can open beside the map. */
export type ListName = 'army' | 'log';

/** What the player is looking at and in the middle of doing. */
export interface Selection {
  province: number | null;
  /** Ids of corps: one that is the player's own or an ally's, or several that are all its own. */
  corps: readonly number[];
  /** Country whose panel is open. */
  faction: number | null;
  /** Stays open behind the panel of a country, which goes back to it. */
  list: ListName | null;
  /** The war that is open in the small panel beside the small map (`frontId`). */
  front: string | null;
  /** A page of the panel of a province, or of the selected corps. */
  page: 'raise' | 'build' | 'calm' | 'reinforce' | null;
  /** A page of the panel of the player's own country. */
  country: 'tax' | 'build' | 'culture' | null;
  /** The building that is looked at among the works of the country. */
  building: string | null;
  /** An order that still needs its target. */
  action: SendAction | 'merge' | null;
  /** Asking whether to declare war, and which province to attack afterwards. */
  confirmWar: { on: number; attack: number | null } | null;
  /** Asking whether the selected corps should go by sea, for the order that is being given. */
  confirmSail: { action: 'attack' | 'move'; to: number } | null;
  /** Asking whether to send the men of the selected corps home. */
  isDisbanding: boolean;
  /** The province whose building may be given up, while that is asked. */
  cancelling: number | null;
  /** The ally whose alliance may be given up, while that is asked. */
  leaving: number | null;
  /** The provinces to annex, while they are chosen. */
  annex: AnnexDraft | null;
  /** Asking about a vassal, or whether to stop annexing a country. */
  realm: { act: RealmAct; on: number } | null;
  /** Demands for peace the player is putting together. */
  draft: Draft | null;
  /** Terms of a peace, while the war is not won. */
  terms: TermsDraft | null;
}

export type SelectionEvent =
  /** `mode`: what the map shows, which decides what opens for a province. */
  | { type: 'picked'; province: number | null; corps: number | null; mode: MapMode; state: GameState }
  /** Everything in a box drawn on the map. */
  | { type: 'boxed'; corps: readonly number[]; state: GameState }
  /** One corps added to the others or taken out. */
  | { type: 'toggled'; corps: number; state: GameState }
  | { type: 'action'; action: Selection['action'] }
  | { type: 'askWar'; on: number; attack: number | null }
  | { type: 'askSail'; action: 'attack' | 'move'; to: number }
  | { type: 'askDisband' }
  | { type: 'askCancel'; province: number | null }
  | { type: 'askLeave'; faction: number | null }
  | { type: 'annex'; annex: AnnexDraft | null }
  | { type: 'askRealm'; act: RealmAct; on: number }
  | { type: 'openFaction'; faction: number }
  | { type: 'closeFaction' }
  | { type: 'list'; list: ListName }
  /** The war that is open already closes. */
  | { type: 'front'; id: string | null }
  | { type: 'page'; page: Selection['page'] }
  | { type: 'country'; page: Selection['country'] }
  | { type: 'building'; building: string | null }
  | { type: 'draft'; draft: Draft | null }
  | { type: 'terms'; terms: TermsDraft | null }
  | { type: 'done' }
  | { type: 'escape' }
  | { type: 'stateChanged'; world: World; state: GameState };

export const NOTHING_SELECTED: Selection = { province: null, corps: [], faction: null, list: null, front: null, page: null, country: null, building: null, action: null, confirmWar: null, confirmSail: null, isDisbanding: false, cancelling: null, leaving: null, annex: null, realm: null, draft: null, terms: null };

/** What a click on the map opens. */
function pick({ province, corps, mode, state }: Extract<SelectionEvent, { type: 'picked' }>): Selection {
  const plain: Selection = { ...NOTHING_SELECTED, province, corps: corps === null ? [] : [corps] };
  if (corps !== null || province === null || isSea(state, province)) return plain;
  const owner = state.owner[province] ?? 0;
  // The country is what is picked, not this part of it.
  if (mode === 'relations') return owner > 0 ? { ...NOTHING_SELECTED, faction: owner - 1 } : plain;
  if (!isHome(state, state.player, province)) return plain;
  if (mode === 'recruits') return { ...plain, page: 'raise' };
  return mode === 'stability' ? { ...plain, page: 'calm' } : plain;
}

/** The country whose relations the map shows: the one whose panel is open, else that of the player. */
export const viewedOf = ({ faction }: Selection, state: GameState): number => (faction !== null && state.factions[faction]?.alive ? faction : state.player);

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
export const shownList = ({ list, faction, draft, terms }: Selection): ListName | null => (faction === null && draft === null && terms === null ? list : null);

function stepBack(selection: Selection): Selection {
  if (selection.confirmWar) return { ...selection, confirmWar: null };
  if (selection.annex) return { ...selection, annex: null };
  if (selection.realm) return { ...selection, realm: null };
  if (selection.confirmSail) return { ...selection, confirmSail: null };
  if (selection.isDisbanding) return { ...selection, isDisbanding: false };
  if (selection.cancelling !== null) return { ...selection, cancelling: null };
  if (selection.leaving !== null) return { ...selection, leaving: null };
  if (selection.draft) return { ...selection, draft: null };
  if (selection.terms) return { ...selection, terms: null };
  if (selection.front !== null) return { ...selection, front: null };
  if (selection.action) return { ...selection, action: null };
  if (selection.building !== null) return { ...selection, building: null };
  if (selection.country) return { ...selection, country: null };
  if (selection.faction !== null) return { ...selection, faction: null };
  if (selection.page) return { ...selection, page: null };
  return NOTHING_SELECTED;
}

/** Drops everything that no longer exists, and corps that are no longer the player's to look into. Returns the same object when nothing changed. */
function keepValid(selection: Selection, world: World, state: GameState): Selection {
  const { faction, list, front, page, action, confirmWar, confirmSail, isDisbanding, cancelling, leaving, annex, realm, draft, terms } = selection;
  const isGroup = selection.corps.length > 1;
  const corps = state.corps.filter(({ id, faction: owner }) => selection.corps.includes(id) && (isGroup ? owner === state.player : friendly(state, owner, state.player)));
  const isUnchanged = corps.length === selection.corps.length;
  const isAlive = (index: number) => state.factions[index]?.alive === true;
  const canAsk = confirmWar !== null && isAlive(confirmWar.on) && !warBetween(state, state.player, confirmWar.on) && (confirmWar.attack === null || corps.length > 0);
  const [one] = corps;
  const canFill = corps.length === 1 && one !== undefined && one.faction === state.player && !one.engaged && isHome(state, state.player, one.at);
  const canStay = page === 'reinforce' ? canFill : selection.province !== null && holderOf(state, selection.province) === state.player + 1;
  const isOpen = faction !== null && isAlive(faction);
  const canSend = corps.some(({ engaged }) => !engaged);
  const next: Selection = {
    // A corps that is looked at takes the view along when it marches.
    province: corps.length === 1 ? (corps[0]?.at ?? null) : selection.province,
    corps: isUnchanged ? selection.corps : corps.map(({ id }) => id),
    faction: isOpen ? faction : null,
    list,
    front: front !== null && ownWars(state).some((war) => frontId(war) === front) ? front : null,
    page: canStay ? page : null,
    country: isOpen ? selection.country : null,
    building: isOpen ? selection.building : null,
    action: canSend ? action : null,
    confirmWar: canAsk ? confirmWar : null,
    confirmSail: canSend ? confirmSail : null,
    isDisbanding: isDisbanding && corps.some(({ faction: owner, engaged }) => owner === state.player && !engaged),
    cancelling: cancelling !== null && state.works[cancelling] ? cancelling : null,
    leaving: leaving !== null && allied(state, state.player, leaving) ? leaving : null,
    annex: annex && annexProblem(world, state, state.player, annex.of) === null && annex.provinces.every((province) => state.owner[province] === annex.of + 1) ? annex : null,
    realm: realm && realmProblem(world, state, realm.act, realm.on) === null ? realm : null,
    draft: draft && isOnTable(state, draft.from, draft.parley) ? draft : null,
    terms: terms && isOnTable(state, terms.to, terms.parley) ? terms : null,
  };
  const isSame = next.province === selection.province && next.corps === selection.corps && next.faction === faction && next.front === front && next.page === page && next.action === action && next.confirmWar === confirmWar && next.confirmSail === confirmSail
    && next.country === selection.country && next.building === selection.building && next.isDisbanding === isDisbanding && next.cancelling === cancelling && next.leaving === leaving && next.annex === annex && next.realm === realm && next.draft === draft && next.terms === terms;
  return isSame ? selection : next;
}

export function select(selection: Selection, event: SelectionEvent): Selection {
  switch (event.type) {
    case 'picked': return pick(event);
    case 'boxed': return army(event.state, event.corps);
    case 'toggled': return toggle(selection, event.corps, event.state);
    case 'action': return { ...selection, action: event.action, confirmWar: null, confirmSail: null, isDisbanding: false };
    case 'askWar': return { ...selection, confirmWar: { on: event.on, attack: event.attack }, confirmSail: null, realm: null };
    case 'askSail': return { ...selection, confirmWar: null, confirmSail: { action: event.action, to: event.to } };
    case 'askDisband': return selection.corps.length === 1 ? { ...selection, action: null, confirmWar: null, confirmSail: null, isDisbanding: true } : selection;
    case 'askCancel': return { ...selection, cancelling: event.province };
    case 'askLeave': return { ...selection, leaving: event.faction };
    case 'annex': return { ...selection, annex: event.annex, confirmWar: null, leaving: null, realm: null };
    case 'askRealm': return { ...selection, realm: { act: event.act, on: event.on }, confirmWar: null, leaving: null };
    case 'openFaction': return { ...selection, faction: event.faction, front: null, country: null, building: null, action: null, confirmWar: null, confirmSail: null, isDisbanding: false, cancelling: null, leaving: null, annex: null, realm: null, draft: null, terms: null };
    case 'closeFaction': return { ...selection, faction: null, country: null, building: null, confirmWar: null, confirmSail: null, cancelling: null, leaving: null, annex: null, realm: null };
    case 'country': return { ...selection, country: event.page, building: null, cancelling: null };
    case 'building': return { ...selection, building: event.building, cancelling: null };
    case 'list': return shownList(selection) === event.list ? NOTHING_SELECTED : { ...NOTHING_SELECTED, list: event.list };
    case 'front': return { ...selection, front: event.id === selection.front ? null : event.id };
    case 'page': return { ...selection, page: event.page, cancelling: null };
    case 'draft': return { ...selection, draft: event.draft, front: null, action: null, confirmWar: null, confirmSail: null, isDisbanding: false, leaving: null, realm: null };
    case 'terms': return { ...selection, terms: event.terms, front: null, action: null, confirmWar: null, confirmSail: null, isDisbanding: false, leaving: null, realm: null };
    case 'done': return { ...selection, page: null, action: null, confirmWar: null, confirmSail: null, isDisbanding: false, cancelling: null, leaving: null, annex: null, realm: null, draft: null, terms: null };
    case 'escape': return stepBack(selection);
    case 'stateChanged': return keepValid(selection, event.world, event.state);
  }
}
