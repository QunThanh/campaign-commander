import type { World } from './rules.ts';
import type { GameState } from './state.ts';

/**
 * Place of a lord among those alive, by the points of land and buildings. Never by men: that would tell what walls hide.
 * Equals share a place.
 */
export function standingOf(w: World, s: GameState, faction: number): { place: number; of: number } {
  const points = s.factions.map(() => 0);
  s.owner.forEach((owner, province) => {
    if (owner === 0) return;
    points[owner - 1] = (points[owner - 1] ?? 0) + w.rules.peace.provincePoints(w, s, province, s.factions[owner - 1]?.capital === province);
  });
  const lords = s.factions.flatMap(({ alive, kind }, i) => (alive && kind === 'major' ? [points[i] ?? 0] : []));
  return { place: 1 + lords.filter((other) => other > (points[faction] ?? 0)).length, of: lords.length };
}
