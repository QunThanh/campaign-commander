import { warBetween } from '../core/diplomacy.ts';
import { connectedOf, demandProblem, priceOf, type DemandProblem } from '../core/peace.ts';
import type { World } from '../core/rules.ts';
import type { GameState } from '../core/state.ts';

/** Demands the player is putting together. */
export interface Draft { from: number; provinces: number[]; men: number; money: number }
export interface DraftView { price: number; points: number; problem: DemandProblem | null; addable: ReadonlySet<number> }

/** What a draft costs and what could still be added, or null when that war is over. */
export function viewDraft(w: World, s: GameState, draft: Draft): DraftView | null {
  const war = warBetween(s, s.player, draft.from);
  if (!war) return null;
  const { provinces } = draft;
  const isAddable = (province: number) =>
    s.owner[province] === draft.from + 1 && !provinces.includes(province) && demandProblem(w, s, war, s.player, { ...draft, provinces: [...provinces, province] }) === null;
  return {
    price: priceOf(w, s, war, s.player, draft),
    points: w.rules.peace.score(w, s, war, s.player).points,
    problem: demandProblem(w, s, war, s.player, draft),
    addable: new Set(s.owner.flatMap((_, province) => (isAddable(province) ? [province] : []))),
  };
}

/** Adds a province, or takes it out together with land that is no longer connected without it. */
export function toggleProvince(w: World, s: GameState, draft: Draft, province: number): Draft {
  if (!draft.provinces.includes(province)) return { ...draft, provinces: [...draft.provinces, province] };
  return { ...draft, provinces: connectedOf(w, s, s.player, draft.provinces.filter((other) => other !== province)) };
}
