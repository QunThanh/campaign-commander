import { headOf } from '../core/diplomacy.ts';
import { isJustWar } from '../core/relations.ts';
import type { World } from '../core/rules.ts';
import type { GameState, War } from '../core/state.ts';
import { bordersOfGroup, gainOfLand, gainOfWar, isPunished } from '../core/tyranny.ts';
import { groupStrengths } from '../core/vassals.ts';

// How resented a country is, for the bars that show it, and who goes to war together because of it. Everybody sees who conquers what, so the bar of another country is no secret.

const MOST = 100;
export type Tone = 'calm' | 'warm' | 'hot';
/** `more` is what something the player thinks of would add, never beyond the end of the bar. `marks` are the values from which neighbours resent it and the player is warned. */
export interface TyrannyView { faction: number; value: number; more: number; tone: Tone; marks: readonly [number, number]; isPunished: boolean }

/** The bar of a country, or null where the rules know nothing of it or it has none. The head of a group answers for all of it. */
export function tyrannyOf(w: World, s: GameState, of: number, gain = 0): TyrannyView | null {
  const { tyranny } = w.bundle.balance;
  const faction = headOf(s, of);
  const country = s.factions[faction];
  if (!tyranny || !country?.alive || country.kind !== 'major') return null;
  const { resentedAt, warnAt } = tyranny;
  const value = country.tyranny;
  const isHeld = isPunished(s, faction);
  return { faction, value, more: isHeld ? 0 : Math.min(MOST - value, gain), tone: value >= warnAt ? 'hot' : value >= resentedAt ? 'warm' : 'calm', marks: [resentedAt, warnAt], isPunished: isHeld };
}

/** What the player would be resented for. */
export const gainInWar = {
  declared: (w: World, s: GameState, on: number): number => gainOfWar(w, isJustWar(w, s, s.player, on)),
  /** Land taken from somebody who is punished is free. */
  land: (w: World, s: GameState, war: War, provinces: readonly number[]): number => (war.isPunitive ? 0 : gainOfLand(w, s, provinces)),
};

/** Somebody who punishes a tyrant, or could, and why. The strength is that of its whole group, in points. */
export interface Punisher { faction: number; strength: number; role: 'leader' | 'neighbour' | 'friend' }

export function membersOf(w: World, s: GameState, factions: readonly number[], tyrant: number, leader: number | null = null): Punisher[] {
  const strengths = groupStrengths(w, s);
  const around = new Set(bordersOfGroup(w, s, headOf(s, tyrant)));
  return factions.map((faction) => ({ faction, strength: Math.round(strengths[faction] ?? 0), role: faction === leader ? 'leader' : around.has(faction) ? 'neighbour' : 'friend' }));
}
