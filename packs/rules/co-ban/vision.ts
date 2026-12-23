import { friendly } from '../../../src/core/diplomacy.ts';
import type { Rules } from '../../../src/core/rules.ts';
import { holderOf } from '../../../src/core/state.ts';

const vision: Rules['vision'] = {
  sees(w, s, viewer, province) {
    const holder = holderOf(s, province);
    if (holder > 0 && friendly(s, viewer, holder - 1)) return 'all';
    const posts = (w.graph.neighbours[province] ?? []).filter((next) => holderOf(s, next) === viewer + 1);
    if (posts.length === 0) return 'nothing';
    if ((s.wall[province] ?? 0) <= 0) return 'total';
    const { tower } = w.bundle.balance.buildings;
    return posts.some((next) => s.buildings[next]?.includes(tower)) ? 'total' : 'nothing';
  },
};
export default vision;
