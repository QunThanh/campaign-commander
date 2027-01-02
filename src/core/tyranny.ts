import { allied, countriesAtWar, headOf, lordOf, punishedIn } from './diplomacy.ts';
import { changeOpinion } from './relations.ts';
import type { World } from './rules.ts';
import type { GameState, TurnEvent, TyrannyReason } from './state.ts';

// How much everybody resents the conquests of a country. Its head answers for a whole group. Without `tyranny` in the balance nothing of this exists.

const MOST = 100;
const DECIMALS = 100;
/** Sums of shares have to stay comparable with the levels in the balance. */
const rounded = (value: number): number => Math.round(value * DECIMALS) / DECIMALS;

/** Whether others have gone to war together against a country. */
export const isPunished = (s: GameState, faction: number): boolean => s.wars.some((war) => punishedIn(war) === faction);

/** What declaring a war adds. */
export function gainOfWar(w: World, just: boolean): number {
  const { tyranny } = w.bundle.balance;
  if (!tyranny) return 0;
  return just ? tyranny.justWar : tyranny.unjustWar;
}

/** What taking provinces by war adds, by their share of the points of the whole map. Ask before they change hands. Empty land and that of rebels is free. */
export function gainOfLand(w: World, s: GameState, provinces: readonly number[]): number {
  const { tyranny } = w.bundle.balance;
  const counted = provinces.filter((province) => s.factions[(s.owner[province] ?? 0) - 1]?.isRebel === false);
  if (!tyranny || counted.length === 0) return 0;
  const points = (province: number) => w.rules.peace.provincePoints(w, s, province, s.factions[(s.owner[province] ?? 0) - 1]?.capital === province);
  const all = s.owner.reduce((sum, _, province) => sum + points(province), 0);
  const taken = counted.reduce((sum, province) => sum + points(province), 0);
  return all > 0 ? rounded((MOST * taken * tyranny.perLandPercent) / all) : 0;
}

/** Makes the head of a group more resented. Nothing changes while it is being punished. */
export function addTyranny(w: World, s: GameState, faction: number, by: number, why: TyrannyReason): TurnEvent[] {
  const { tyranny } = w.bundle.balance;
  const head = headOf(s, faction);
  const country = s.factions[head];
  if (!tyranny || !country?.alive || country.kind !== 'major' || isPunished(s, head)) return [];
  const before = country.tyranny;
  country.tyranny = rounded(Math.min(MOST, before + by));
  const added = rounded(country.tyranny - before);
  if (added <= 0) return [];
  const isWarned = before < tyranny.warnAt && country.tyranny >= tyranny.warnAt;
  return [{ type: 'tyranny', faction: head, by: added, why }, ...(isWarned ? [{ type: 'tyrannyWarning' as const, faction: head }] : [])];
}

/** Once nobody punishes a country any more it starts anew, but not as if nothing had been. */
export function forgive(w: World, s: GameState, faction: number): void {
  const { tyranny } = w.bundle.balance;
  const country = s.factions[faction];
  if (tyranny && country?.alive && !isPunished(s, faction)) country.tyranny = tyranny.afterPeace;
}

/** Who speaks for the countries around the land of a lord and its vassals, in one pass over the map. */
export function bordersOfGroup(w: World, s: GameState, head: number): number[] {
  const heads = s.factions.map((_, faction) => headOf(s, faction));
  const found = new Set<number>();
  s.owner.forEach((owner, province) => {
    if (owner === 0 || heads[owner - 1] !== head) return;
    for (const next of w.graph.neighbours[province] ?? []) {
      const other = heads[(s.owner[next] ?? 0) - 1];
      if (other !== undefined && other !== head) found.add(other);
    }
  });
  return [...found].sort((a, b) => a - b);
}

/** One turn: neighbours like a tyrant less, and whoever has no war to fight is slowly forgiven. Whoever is being punished, or waits for it, stays where it is. */
export function advanceTyranny(w: World, s: GameState): void {
  const { tyranny } = w.bundle.balance;
  if (!tyranny || s.factions.every((country) => country.tyranny === 0)) return;
  const isAtWar = countriesAtWar(s);
  s.factions.forEach((country, faction) => {
    if (!country.alive || country.tyranny === 0 || isPunished(s, faction)) return;
    if (country.tyranny >= tyranny.resentedAt && lordOf(s, faction) === null) {
      for (const other of bordersOfGroup(w, s, faction)) if (s.factions[other]?.kind === 'major' && !allied(s, faction, other)) changeOpinion(w, s, faction, other, tyranny.resentment);
    }
    if (!isAtWar.has(faction) && country.tyranny < tyranny.punishedAt) country.tyranny = rounded(Math.max(0, country.tyranny - tyranny.calm));
  });
}
