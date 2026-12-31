import { bombardTargets } from './bombard.ts';
import { friendly } from './diplomacy.ts';
import { attackable, canCapture, heldByFriend, planOf, reachable } from './march.ts';
import { canDeclareWar } from './peace.ts';
import type { World } from './rules.ts';
import { holderOf, isSea, menOf, type Corps, type GameState } from './state.ts';

/** Orders that need a place to go to or fire at. */
export type SendAction = 'attack' | 'move' | 'bombard';

/** Places a corps can be sent to; only a move may end at sea. Attacks include countries that would need a declaration of war first. */
export function targetsOf(w: World, s: GameState, corps: Corps, action: SendAction): number[] {
  if (corps.engaged) return [];
  if (action === 'bombard') return bombardTargets(w, s, corps);
  if (action === 'attack' && (corps.engines > 0 || !canCapture(w, corps))) return [];
  const places = reachable(w, s, corps);
  if (action === 'move') return places.filter((province) => province !== corps.at && (isSea(s, province) || heldByFriend(s, corps.faction, province)));
  return places.filter((province) => !heldByFriend(s, corps.faction, province)
    && (attackable(s, corps.faction, province) || canDeclareWar(s, corps.faction, holderOf(s, province) - 1)));
}

/** Own and allied corps that reach the province in the same turn as this one. */
function attackersWith(w: World, s: GameState, corps: Corps, province: number): Corps[] {
  const turnsOf = (one: Corps) => planOf(w, s, one)?.turns;
  const turns = turnsOf({ ...corps, order: { type: 'attack', to: province } });
  const others = s.corps.filter((other) =>
    other.id !== corps.id && other.order?.type === 'attack' && other.order.to === province && friendly(s, other.faction, corps.faction) && turnsOf(other) === turns);
  return [corps, ...others];
}

/** Our power over theirs as far as the player can tell, or null when it cannot see the defenders. */
export function oddsOf(w: World, s: GameState, corps: Corps, province: number): number | null {
  const { combat, vision } = w.rules;
  const holder = holderOf(s, province);
  if (holder > 0 && vision.sees(w, s, s.player, province) === 'nothing') return null;
  // The player knows how many they are, not what they are or what they were told to do.
  const known = (other: Corps): Corps => {
    if (other.at !== province || friendly(s, other.faction, s.player)) return other;
    return { ...other, units: [{ class: w.bundle.balance.regularClass, lag: 0, men: menOf(other) }], order: null, wins: 0 };
  };
  const seen: GameState = { ...s, corps: s.corps.map(known) };
  return combat.attackPower(w, s, attackersWith(w, s, corps, province), province) / Math.max(1, combat.defencePower(w, seen, province, [corps.faction]));
}
