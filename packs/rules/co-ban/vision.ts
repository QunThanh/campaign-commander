import { friendly } from '../../../src/core/diplomacy.ts';
import type { Rules, World } from '../../../src/core/rules.ts';
import { corpsAt, holderOf, isSea, type GameState } from '../../../src/core/state.ts';

const isOnBoard = (s: GameState, viewer: number, zone: number): boolean => corpsAt(s, zone).some((corps) => corps.faction === viewer);

/** Zones at our coast, with our corps, or next to one with our corps. */
const seesZone = (w: World, s: GameState, viewer: number, zone: number): boolean =>
  isOnBoard(s, viewer, zone) || (w.graph.ways[zone] ?? []).some((next) => (isSea(s, next) ? isOnBoard(s, viewer, next) : holderOf(s, next) === viewer + 1));

const vision: Rules['vision'] = {
  sees(w, s, viewer, province) {
    if (isSea(s, province)) return seesZone(w, s, viewer, province) ? 'total' : 'nothing';
    const holder = holderOf(s, province);
    if (holder > 0 && friendly(s, viewer, holder - 1)) return 'all';
    const posts = (w.graph.neighbours[province] ?? []).filter((next) => holderOf(s, next) === viewer + 1);
    // A corps at sea looks at the coast as one in the next province would.
    if (posts.length === 0 && !w.graph.coasts[province]?.some((zone) => isOnBoard(s, viewer, zone))) return 'nothing';
    if ((s.wall[province] ?? 0) <= 0) return 'total';
    const { tower } = w.bundle.balance.buildings;
    return posts.some((next) => s.buildings[next]?.includes(tower)) ? 'total' : 'nothing';
  },
};
export default vision;
