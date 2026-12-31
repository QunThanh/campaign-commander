import { warBetween } from '../core/diplomacy.ts';
import { isWeaker } from '../core/vassals.ts';
import { connectedOf, demandProblem, priceOf, wouldOutgrow, type DemandProblem } from '../core/peace.ts';
import type { World } from '../core/rules.ts';
import { heldFrom, leadOf, termsProblem, valueOf, type TermsProblem } from '../core/settlement.ts';
import type { GameState, Terms } from '../core/state.ts';

/** Demands the player is putting together. */
export interface Draft { from: number; provinces: number[]; men: number; money: number; vassal: boolean }
/** `vassalPrice` is what making them a vassal costs, whether it is asked for or not, and `canObey` whether they are weak enough for it. `outgrows`: once land goes back they would be stronger. */
export interface DraftView { price: number; points: number; vassalPrice: number; canObey: boolean; outgrows: boolean; problem: DemandProblem | null; addable: ReadonlySet<number> }

/** What a draft costs and what could still be added, or null when that war is over. */
export function viewDraft(w: World, s: GameState, draft: Draft): DraftView | null {
  const war = warBetween(s, s.player, draft.from);
  if (!war) return null;
  const { provinces } = draft;
  const isAddable = (province: number) =>
    s.owner[province] === draft.from + 1 && !provinces.includes(province) && demandProblem(w, s, war, s.player, { ...draft, provinces: [...provinces, province] }) === null;
  const { points } = w.rules.peace.score(w, s, war, s.player);
  const problem = demandProblem(w, s, war, s.player, draft);
  return {
    price: priceOf(w, s, war, s.player, draft), points, vassalPrice: w.rules.peace.vassalPrice(w, points), canObey: isWeaker(w, s, draft.from, s.player),
    problem, outgrows: problem === null && draft.vassal && wouldOutgrow(w, s, war, s.player, draft),
    addable: new Set(s.owner.flatMap((_, province) => (isAddable(province) ? [province] : []))),
  };
}

/** Adds a province, or takes it out together with land that is no longer connected without it. */
export function toggleProvince(w: World, s: GameState, draft: Draft, province: number): Draft {
  if (!draft.provinces.includes(province)) return { ...draft, provinces: [...draft.provinces, province] };
  return { ...draft, provinces: connectedOf(w, s, s.player, draft.provinces.filter((other) => other !== province)) };
}

/** Terms of a peace the player is putting together before the war is won. Money is entered on either side. */
export interface TermsDraft { to: number; take: readonly number[]; give: readonly number[]; asked: number; offered: number }
/** `value` is what the player asks for and `lead` by how much it is ahead, both in points; `chance` that they agree. */
export interface TermsView { terms: Terms; takeable: number[]; giveable: number[]; value: number; lead: number; chance: number; problem: TermsProblem | null }

/** The terms as they would be offered, without land that is no longer held. */
export function termsOf(s: GameState, { to, take, give, asked, offered }: TermsDraft): Terms {
  const [takeable, giveable] = [heldFrom(s, s.player, to), heldFrom(s, to, s.player)];
  return { take: takeable.filter((province) => take.includes(province)), give: giveable.filter((province) => give.includes(province)), money: asked - offered };
}

/** What terms are worth and how likely they are to be accepted, or null when that war is over. */
export function viewTerms(w: World, s: GameState, draft: TermsDraft): TermsView | null {
  const { to, asked, offered } = draft;
  const { player } = s;
  const war = warBetween(s, player, to);
  if (!war) return null;
  const terms = termsOf(s, draft);
  const [value, lead] = [valueOf(w, s, war, player, terms), leadOf(w, s, war, player)];
  const isMoney = [asked, offered].every((money) => Number.isInteger(money) && money >= 0);
  return {
    terms, value, lead, takeable: heldFrom(s, player, to), giveable: heldFrom(s, to, player), chance: w.rules.peace.termsChance(w, s, player, to, value, lead),
    problem: isMoney ? termsProblem(w, s, player, to, terms) : 'badMoney',
  };
}

/** Adds a province to what is asked for or given, whichever it can be, or takes it out again. */
export function toggleTerm(s: GameState, draft: TermsDraft, province: number): TermsDraft {
  const toggled = (list: readonly number[]) => (list.includes(province) ? list.filter((one) => one !== province) : [...list, province]);
  if (heldFrom(s, s.player, draft.to).includes(province)) return { ...draft, take: toggled(draft.take) };
  if (heldFrom(s, draft.to, s.player).includes(province)) return { ...draft, give: toggled(draft.give) };
  return draft;
}
