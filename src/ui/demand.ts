import { isOpen, seatsOf, type Seat } from '../core/council.ts';
import { punishedIn, warBetween } from '../core/diplomacy.ts';
import { isWeaker } from '../core/vassals.ts';
import { connectedOf, demandProblem, priceOf, provincesOf, wouldOutgrow, type DemandProblem } from '../core/peace.ts';
import type { World } from '../core/rules.ts';
import { heldFrom, leadOf, partyOf, signProblem, termsProblem, valueOf, type TermsProblem } from '../core/settlement.ts';
import { isTheirs, pointsOf, sharePrice, sharesProblem } from '../core/spoils.ts';
import type { Demand, GameState, Parley, Share, Terms, War } from '../core/state.ts';

/** The parley of this turn in which the player, who helps `by`, is asked about its war with `on`. */
const parleyWith = (s: GameState, by: number, on: number): Parley | undefined => s.parleys.find((one) => one.by === by && one.on === on && isOpen(s, one));
/** The war a table is about: one of the player, or that of the ally it is asked by. */
function warOf(s: GameState, on: number, parley: number | null): War | undefined {
  if (parley !== null && !parleyWith(s, parley, on)) return undefined;
  return warBetween(s, parley ?? s.player, on);
}
/** Whether the war a table is about still goes on. */
export const isOnTable = (s: GameState, on: number, parley: number | null): boolean => warOf(s, on, parley) !== undefined;

// ---------- Demands of a winner ----------

/** Demands the player is putting together. What stands here itself is the part of the player. */
export interface Draft {
  from: number;
  provinces: number[];
  men: number;
  money: number;
  vassal: boolean;
  /** The parts of the others. Null until the player changes one: then they are worked out anew from what the player leaves. */
  shares: Share[] | null;
  /** Whose part is open. */
  tab: number;
  /** The ally whose war it is, or null for one of the player. */
  parley: number | null;
}
export const newDraft = (player: number, from: number, parley: number | null = null): Draft => ({ from, provinces: [], men: 0, money: 0, vassal: false, shares: null, tab: player, parley });

/** What one country gets, what that costs and the points it has. */
export interface Part extends Share { price: number; points: number; problem: DemandProblem | null }
/**
 * `price` and `points` are those of the part that is open, and so are the provinces that can be added. `problem`: why it cannot be signed as a whole.
 * `vassalPrice` is what making them a vassal costs, whether it is asked for or not, and `canObey` whether they are weak enough for it. `outgrows`: once land goes back they would be stronger.
 */
export interface DraftView { parts: Part[]; price: number; points: number; vassalPrice: number; canObey: boolean; outgrows: boolean; problem: DemandProblem | null; addable: ReadonlySet<number> }

/** What everybody gets, the player first. Land that the player or somebody before them has taken falls out of the parts changed by hand, and so does land that is no longer connected. */
function sharesIn(w: World, s: GameState, war: War, draft: Draft): Share[] {
  const { player } = s;
  const { from, provinces, men, money, vassal, shares, parley } = draft;
  const own: Share = { faction: player, provinces, money, ...(men === 0 ? {} : { men }) };
  const others = partyOf(s, war, parley ?? player).filter((faction) => faction !== player);
  if (others.length === 0) return [own];
  if (shares === null && parley === null) return [own, ...w.rules.ai.shares(w, s, war, player, { provinces, men, money, vassal })];
  if (shares === null && parley !== null) {
    const wish = w.rules.ai.claims(w, s, war, parley, own);
    return [own, { faction: parley, provinces: wish.provinces, money: wish.money }, ...(wish.shares ?? []).filter(({ faction }) => faction !== player)];
  }
  const taken = new Set(provinces);
  // In the order they had, and whoever has come since at the end.
  const order = [...new Set([...(shares ?? []).map(({ faction }) => faction).filter((faction) => others.includes(faction)), ...others])];
  return [own, ...order.map((faction): Share => {
    const given = shares?.find((share) => share.faction === faction);
    const left = connectedOf(w, s, faction, (given?.provinces ?? []).filter((province) => !taken.has(province) && isTheirs(s, war, from, province)));
    for (const province of left) taken.add(province);
    return { faction, provinces: left, money: given?.money ?? 0 };
  })];
}

const demandFrom = ({ vassal, parley }: Draft, parts: readonly Share[]): Demand => {
  const main = parts.find(({ faction }) => faction === parley) ?? parts[0];
  const shares = parts.filter((part) => part !== main).map(({ faction, provinces, money, men }) => ({ faction, provinces, money, ...(men ? { men } : {}) }));
  return { provinces: main?.provinces ?? [], men: main?.men ?? 0, money: main?.money ?? 0, vassal: parley === null && vassal, ...(shares.length > 0 ? { shares } : {}) };
};

/** The demand as it would be signed. */
export function demandOf(w: World, s: GameState, draft: Draft): Demand {
  const war = warOf(s, draft.from, draft.parley);
  return demandFrom(draft, war ? sharesIn(w, s, war, draft) : [{ faction: s.player, provinces: draft.provinces, money: draft.money, men: draft.men }]);
}

/** What a draft costs and what could still be added, or null when that war is over. */
export function viewDraft(w: World, s: GameState, draft: Draft): DraftView | null {
  const { from, vassal, parley, tab } = draft;
  const war = warOf(s, from, parley);
  if (!war) return null;
  const main = parley ?? s.player;
  const shares = sharesIn(w, s, war, draft);
  const treasury = Math.max(0, s.factions[from]?.money ?? 0);
  const mainDemand = ({ provinces, money, men = 0 }: Share): Demand => ({ provinces, money, men, vassal: parley === null && vassal });
  /** Why a part is not possible by itself, when those before it have what they have. */
  const problemOf = (share: Share, before: readonly Share[]): DemandProblem | null => {
    const gone = before.reduce((sum, { money }) => sum + money, 0);
    if (share.faction === main) return demandProblem(w, s, war, main, mainDemand(share)) ?? (share.money > 0 && share.money + gone > treasury ? 'money' : null);
    return sharesProblem(w, s, war, main, { provinces: before.flatMap(({ provinces }) => provinces), money: gone, men: before.reduce((sum, { men = 0 }) => sum + men, 0) }, [share]);
  };
  const parts = shares.map((share, i): Part => ({
    ...share, price: share.faction === main ? priceOf(w, s, war, main, mainDemand(share)) : sharePrice(w, s, war, share), points: pointsOf(w, s, war, share.faction), problem: problemOf(share, shares.slice(0, i)),
  }));

  const at = Math.max(0, shares.findIndex(({ faction }) => faction === tab));
  const open = parts[at];
  const others = new Set(shares.flatMap(({ provinces }, i) => (i === at ? [] : provinces)));
  const land = provincesOf(s, from);
  // What the computer gets makes room by itself, what has been chosen by hand does not. Whoever has to obey keeps something.
  const isTooMuch = (province: number) => parley === null && vassal && (at > 0 || draft.shares !== null) && new Set([...others, ...(open?.provinces ?? []), province]).size >= land.length;
  const isAddable = (province: number) => open !== undefined && !open.provinces.includes(province) && (at === 0 || !others.has(province)) && !isTooMuch(province)
    && problemOf({ ...shares[at]!, provinces: [...open.provinces, province] }, shares.slice(0, at)) === null;

  const demand = demandFrom(draft, shares);
  const problem = demandProblem(w, s, war, main, demand);
  const { points } = w.rules.peace.score(w, s, war, main);
  return {
    parts, price: open?.price ?? 0, points: open?.points ?? 0, vassalPrice: w.rules.peace.vassalPrice(w, points), canObey: parley === null && !war.isPunitive && isWeaker(w, s, from, s.player),
    problem, outgrows: problem === null && demand.vassal === true && wouldOutgrow(w, s, war, main, demand), addable: new Set(land.filter(isAddable)),
  };
}

/** Changes the part that is open. Changing one of the computer keeps all of them as they are now. */
function change(w: World, s: GameState, draft: Draft, how: (part: Share) => Partial<Share>): Draft {
  const { from, parley, tab, provinces, money, men } = draft;
  if (tab === s.player) return { ...draft, ...how({ faction: tab, provinces, money, men }) };
  const war = warOf(s, from, parley);
  if (!war) return draft;
  return { ...draft, shares: sharesIn(w, s, war, draft).slice(1).map((share) => (share.faction === tab ? { ...share, ...how(share) } : share)) };
}

export const setPart = (w: World, s: GameState, draft: Draft, part: { money?: number; men?: number }): Draft => change(w, s, draft, () => part);

/** Adds a province to the part that is open, or takes it out together with land that is no longer connected without it. */
export function toggleProvince(w: World, s: GameState, draft: Draft, province: number): Draft {
  return change(w, s, draft, ({ faction, provinces }) => ({
    provinces: provinces.includes(province) ? connectedOf(w, s, faction, provinces.filter((other) => other !== province)) : [...provinces, province],
  }));
}

// ---------- Peace with terms ----------

/** Terms of a peace the player is putting together before the war is won. Money is entered on either side. */
export interface TermsDraft {
  to: number;
  take: readonly number[];
  give: readonly number[];
  asked: number;
  offered: number;
  /** Money for those who help the main country, by faction. */
  helped: Readonly<Record<number, number>>;
  /** The ally whose war it is and whose terms these were, or null for a war of the player. */
  parley: number | null;
}
export const newTerms = (to: number): TermsDraft => ({ to, take: [], give: [], asked: 0, offered: 0, helped: {}, parley: null });
/** What an ally wants to offer, for the player to change. */
export const talksOf = ({ by, on, terms }: Parley): TermsDraft => ({
  to: on, parley: by, take: terms?.take ?? [], give: terms?.give ?? [], asked: Math.max(0, terms?.money ?? 0), offered: Math.max(0, -(terms?.money ?? 0)),
  helped: Object.fromEntries((terms?.helped ?? []).map(({ faction, money }) => [faction, money])),
});
/** `value` is what is asked for and `lead` by how much that side is ahead, both in points; `chance` that they agree. `seats`: how the own side will vote, empty when nobody is asked. Whoever is punished may not ask for anything (`mayAsk`), and whoever punishes may not give (`mayGive`). */
export interface TermsView { terms: Terms; takeable: number[]; giveable: number[]; value: number; lead: number; chance: number; seats: Seat[]; mayAsk: boolean; mayGive: boolean; problem: TermsProblem | null }

/** Provinces of the other side that the own one holds, those of the main country that the other side holds, and who helps it. */
function tableOf(s: GameState, { to, parley }: TermsDraft): { takeable: number[]; giveable: number[]; helpers: number[]; mayAsk: boolean; mayGive: boolean } {
  const war = warOf(s, to, parley);
  const main = parley ?? s.player;
  if (!war) return { takeable: [], giveable: [], helpers: [], mayAsk: false, mayGive: false };
  const punished = punishedIn(war);
  const [mayAsk, mayGive] = [punished !== main, punished !== to];
  return { takeable: mayAsk ? heldFrom(s, war, to) : [], giveable: mayGive ? heldFrom(s, war, main) : [], helpers: partyOf(s, war, main).slice(1), mayAsk, mayGive };
}

/** The terms as they would be offered, without land that is no longer held. */
export function termsOf(s: GameState, draft: TermsDraft): Terms {
  const { take, give, asked, offered } = draft;
  const { takeable, giveable, helpers, mayAsk, mayGive } = tableOf(s, draft);
  const helped = helpers.map((faction) => ({ faction, money: draft.helped[faction] ?? 0 })).filter(({ money }) => money !== 0);
  return { take: takeable.filter((province) => take.includes(province)), give: giveable.filter((province) => give.includes(province)), money: (mayAsk ? asked : 0) - (mayGive ? offered : 0), ...(helped.length > 0 ? { helped } : {}) };
}

/** What terms are worth and how likely they are to be accepted, or null when that war is over. */
export function viewTerms(w: World, s: GameState, draft: TermsDraft): TermsView | null {
  const { to, asked, offered, parley } = draft;
  const war = warOf(s, to, parley);
  if (!war) return null;
  const main = parley ?? s.player;
  const terms = termsOf(s, draft);
  const { takeable, giveable, helpers, mayAsk, mayGive } = tableOf(s, draft);
  const [value, lead] = [valueOf(w, s, war, main, terms), leadOf(w, s, war, main)];
  const isMoney = [asked, offered, ...(terms.helped ?? []).map(({ money }) => money)].every((money) => Number.isInteger(money) && money >= 0);
  // Whether an ally may offer peace now is its own business.
  const problem = parley === null ? termsProblem(w, s, main, to, terms) : signProblem(w, s, main, to, terms);
  return {
    terms, value, lead, takeable, giveable, mayAsk, mayGive, chance: w.rules.peace.termsChance(w, s, main, to, value, lead), seats: helpers.length > 0 ? seatsOf(w, s, war, main, terms) : [], problem: isMoney ? problem : 'badMoney',
  };
}

/** Adds a province to what is asked for or given, whichever it can be, or takes it out again. What an ally gives is its own business. */
export function toggleTerm(s: GameState, draft: TermsDraft, province: number): TermsDraft {
  const toggled = (list: readonly number[]) => (list.includes(province) ? list.filter((one) => one !== province) : [...list, province]);
  const { takeable, giveable } = tableOf(s, draft);
  if (takeable.includes(province)) return { ...draft, take: toggled(draft.take) };
  if (draft.parley === null && giveable.includes(province)) return { ...draft, give: toggled(draft.give) };
  return draft;
}
