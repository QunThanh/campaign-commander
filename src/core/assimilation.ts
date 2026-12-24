import type { Turn } from './battle.ts';
import { isHome } from './recruit.ts';
import type { World } from './rules.ts';
import type { GameState } from './state.ts';

export type AssimilationProblem = 'notYours' | 'sameCulture' | 'alreadyAssimilating' | 'notAssimilating';

/** Keeps shares that do not add up exactly from counting as more than they are. */
const ALMOST = 1e-9;

/** Why a country cannot begin to assimilate a province, or null. */
export function assimilationProblem(w: World, s: GameState, faction: number, province: number): AssimilationProblem | null {
  if (!isHome(s, faction, province)) return 'notYours';
  if (s.assimilation[province]) return 'alreadyAssimilating';
  return w.rules.stability.foreignShare(s, province) > 0 ? null : 'sameCulture';
}

export function assimilate(w: World, s: GameState, faction: number, province: number): AssimilationProblem | null {
  const problem = assimilationProblem(w, s, faction, province);
  if (problem) return problem;
  const own = s.factions[faction]?.culture;
  const from = Object.fromEntries(Object.entries(s.cultures[province] ?? {}).filter(([culture]) => culture !== own));
  s.assimilation[province] = { left: w.bundle.balance.assimilation.turns, from };
  return null;
}

/** What has been done so far stays. */
export function stopAssimilation(s: GameState, faction: number, province: number): AssimilationProblem | null {
  if (!isHome(s, faction, province)) return 'notYours';
  if (!s.assimilation[province]) return 'notAssimilating';
  s.assimilation[province] = null;
  return null;
}

/** Whether a province can be assimilated and has enough foreign people for it to be worth it. */
export const isWorthAssimilating = (w: World, s: GameState, faction: number, province: number): boolean =>
  assimilationProblem(w, s, faction, province) === null && w.rules.stability.foreignShare(s, province) > w.bundle.balance.assimilation.minShare + ALMOST;

/** Provinces with more foreign people than `minShare` that are not at it yet, and what they add to the costs of a turn. */
export function assimilateEverywhere(w: World, s: GameState, faction: number): { provinces: number[]; cost: number } {
  const provinces = s.owner.flatMap((owner, province) => (owner === faction + 1 && isWorthAssimilating(w, s, faction, province) ? [province] : []));
  return { provinces, cost: Math.round(provinces.reduce((sum, province) => sum + w.rules.economy.assimilationCost(w, s, province), 0)) };
}

export function assimilateAll(w: World, s: GameState, faction: number): AssimilationProblem | null {
  const { provinces } = assimilateEverywhere(w, s, faction);
  for (const province of provinces) assimilate(w, s, faction, province);
  return provinces.length > 0 ? null : 'sameCulture';
}

/** One more turn of it everywhere, except in countries that could not pay for it. */
export function advanceAssimilation({ w, s, events, paused }: Turn): void {
  const { turns } = w.bundle.balance.assimilation;
  s.assimilation.forEach((one, province) => {
    const owner = (s.owner[province] ?? 0) - 1;
    const own = s.factions[owner]?.culture;
    if (!one || own === undefined || paused.has(owner)) return;
    one.left = Math.min(one.left, turns) - 1;
    if (one.left <= 0) {
      s.cultures[province] = { [own]: 1 };
      s.assimilation[province] = null;
      events.push({ type: 'assimilated', province });
      return;
    }
    // Worked out from the first day every time, so that no errors add up.
    const others = Object.entries(one.from).map(([culture, share]) => [culture, (share * one.left) / turns] as const);
    s.cultures[province] = { [own]: 1 - others.reduce((sum, [, share]) => sum + share, 0), ...Object.fromEntries(others) };
  });
}
