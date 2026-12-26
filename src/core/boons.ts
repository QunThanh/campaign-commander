import type { BoonKind } from './packs/types.ts';
import { changeOpinion } from './relations.ts';
import type { World } from './rules.ts';
import { menOf, type GameState } from './state.ts';

// Advantages the player brings into a campaign. The computer never has any, so everything here asks for the faction first.

/** Values of one kind, one for every time the player has it. `building` leaves out those for other buildings. */
function valuesOf({ bundle: { balance } }: World, s: GameState, faction: number, kind: BoonKind, building?: string): number[] {
  if (faction !== s.player || s.boons.length === 0) return [];
  return s.boons.flatMap((id) => {
    const boon = balance.boons[id];
    if (boon?.kind !== kind || (building !== undefined && !boon.buildings.includes(building))) return [];
    return [boon.value];
  });
}

/** What the boons of one kind add up to; 0 for every country but the player's. */
export const boonOf = (w: World, s: GameState, faction: number, kind: BoonKind): number => valuesOf(w, s, faction, kind).reduce((sum, value) => sum + value, 0);

/** What is left of a price or a loss after the cuts of one kind, from 1 down. Cuts multiply, so nothing is ever free. */
export const cutOf = (w: World, s: GameState, faction: number, kind: BoonKind, building?: string): number =>
  valuesOf(w, s, faction, kind, building).reduce((left, value) => left * (1 - value), 1);

/** Gives the player the money, men, experience and friendliness of the first day. Uses no random numbers. */
export function applyBoons(w: World, s: GameState): void {
  const { player } = s;
  const country = s.factions[player];
  if (!country || s.boons.length === 0) return;
  country.money += boonOf(w, s, player, 'money');

  const friendliness = boonOf(w, s, player, 'opinion');
  s.factions.forEach(({ alive, kind }, other) => {
    if (friendliness > 0 && alive && kind === 'major') changeOpinion(w, s, player, other, friendliness);
  });

  const guard = s.corps.find(({ faction, at }) => faction === player && at === country.capital);
  const [unit] = guard?.units ?? [];
  if (!guard || !unit) return;
  const men = boonOf(w, s, player, 'guard');
  unit.men += men;
  guard.homes = { ...guard.homes, [guard.at]: (guard.homes[guard.at] ?? 0) + men };
  Object.assign(guard, { full: menOf(guard), raised: menOf(guard), wins: guard.wins + boonOf(w, s, player, 'veteran') });
}
