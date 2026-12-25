import { friendly, hostile } from '../../../src/core/diplomacy.ts';
import { hasPort, heldByFriend } from '../../../src/core/march.ts';
import type { Rules } from '../../../src/core/rules.ts';
import { corpsAt, holderOf, isSea, menOf } from '../../../src/core/state.ts';

// Reasons to prefer one of several routes with the same number of provinces, in provinces.
const PER_KM = 1e-4;
const NOT_OURS = 0.01;
const KNOWN_ENEMY = 0.03;

const movement: Rules['movement'] = {
  speed(w, corps) {
    const { marchSpeed, siegeClass } = w.bundle.balance;
    const paceOf = (unitClass: string) => marchSpeed[unitClass] ?? 1;
    if (corps.engines > 0) return paceOf(siegeClass);
    const half = menOf(corps) / 2;
    const keepsUp = (pace: number) => corps.units.reduce((sum, unit) => (paceOf(unit.class) >= pace ? sum + unit.men : sum), 0) > half;
    // The fastest pace that more than half of the men can keep.
    return corps.units.map((unit) => paceOf(unit.class)).filter(keepsUp).reduce((best, pace) => Math.max(best, pace), 1);
  },
  canPass(s, faction, province) {
    // The sea is open to everybody.
    if (isSea(s, province)) return true;
    const holder = holderOf(s, province);
    return holder > 0 && (friendly(s, faction, holder - 1) || hostile(s, faction, holder - 1));
  },
  canStep(w, s, faction, from, to, isLast) {
    // Whoever lands on foreign land has to fight for it first.
    if (isSea(s, from)) return isSea(s, to) || isLast || heldByFriend(s, faction, to);
    return !isSea(s, to) || (hasPort(w, s, from) && heldByFriend(s, faction, from));
  },
  stepCost(w, s, corps, from, to) {
    const holder = holderOf(s, to);
    const ours = holder > 0 && friendly(s, corps.faction, holder - 1);
    const blocked = corpsAt(s, to).some((other) => hostile(s, other.faction, corps.faction));
    // Only the player is held to what it can see; an ally's route may bend around corps the player cannot see.
    const known = blocked && (corps.faction !== s.player || w.rules.vision.sees(w, s, corps.faction, to) !== 'nothing');
    return 1 + w.graph.km(from, to) * PER_KM + (ours ? 0 : NOT_OURS) + (known ? KNOWN_ENEMY : 0);
  },
};
export default movement;
