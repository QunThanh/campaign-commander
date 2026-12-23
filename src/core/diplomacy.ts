import type { GameState, War } from './state.ts';

const isPair = ([x, y]: readonly [number, number], a: number, b: number): boolean => (x === a && y === b) || (x === b && y === a);

export const warBetween = (s: GameState, a: number, b: number): War | undefined => s.wars.find((war) => isPair(war.sides, a, b));
export const allied = (s: GameState, a: number, b: number): boolean => s.alliances.some(({ sides }) => isPair(sides, a, b));
export const friendly = (s: GameState, a: number, b: number): boolean => a === b || allied(s, a, b);

export const truceBetween = (s: GameState, a: number, b: number): boolean => s.truces.some((pact) => pact.until > s.turn && isPair(pact.sides, a, b));
/** True while `other` does not want to hear about a ceasefire from `proposer` again. */
export const recentlyRefused = (s: GameState, proposer: number, other: number): boolean =>
  s.refusals.some(({ sides, until }) => until > s.turn && sides[0] === proposer && sides[1] === other);

export const alliesOf = (s: GameState, faction: number): number[] =>
  s.alliances.flatMap(({ sides: [a, b] }) => (a === faction ? [b] : b === faction ? [a] : []));
export const enemiesOf = (s: GameState, faction: number): number[] =>
  s.wars.flatMap(({ sides: [a, b] }) => (a === faction ? [b] : b === faction ? [a] : []));

/** At war, or allied to one side of a war with the other. A truce protects against the wars of allies. */
export function hostile(s: GameState, a: number, b: number): boolean {
  if (a === b || s.wars.length === 0) return false;
  if (warBetween(s, a, b)) return true;
  if (s.alliances.length === 0 || allied(s, a, b) || truceBetween(s, a, b)) return false;
  return alliesOf(s, a).some((ally) => warBetween(s, ally, b)) || alliesOf(s, b).some((ally) => warBetween(s, ally, a));
}

/** Who gets the land and the points when `faction` beats `enemy`: itself when at war, else the ally whose war it is. */
export function principalOf(s: GameState, faction: number, enemy: number): number {
  if (warBetween(s, faction, enemy)) return faction;
  return alliesOf(s, faction).find((ally) => warBetween(s, ally, enemy)) ?? faction;
}

/** Counts men that `victim` lost to `by` in the war that made them enemies. */
export function recordKilled(s: GameState, victim: number, by: number, men: number): void {
  const war = warBetween(s, victim, principalOf(s, by, victim));
  if (!war) return;
  war.stakes[war.sides[0] === victim ? 0 : 1].killed += men;
}

/** What a country is to the player. */
export type Relation = 'self' | 'ally' | 'enemy' | 'other';
export function relationOf(s: GameState, faction: number): Relation {
  if (faction === s.player) return 'self';
  if (allied(s, s.player, faction)) return 'ally';
  return hostile(s, s.player, faction) ? 'enemy' : 'other';
}
