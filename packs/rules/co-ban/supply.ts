import { friendly, hostile } from '../../../src/core/diplomacy.ts';
import type { Rules, World } from '../../../src/core/rules.ts';
import { corpsAt, holderOf, menOf, type Corps, type GameState } from '../../../src/core/state.ts';

/** Enemy corps next door only surround from this many provinces, and when they are at least half of the neighbours. */
const SURROUNDED_FROM = 2;

const heldByFriends = (s: GameState, faction: number, province: number): boolean => {
  const holder = holderOf(s, province);
  return holder > 0 && friendly(s, faction, holder - 1);
};

/** Land connected to `sources` through provinces of the faction and its allies. Stops early once `goal` is reached. */
function connected(w: World, s: GameState, faction: number, sources: number[], goal = -1): Set<number> {
  const area = new Set(sources);
  for (const at of area) {
    if (at === goal) return area;
    for (const next of w.graph.neighbours[at] ?? []) if (!area.has(next) && heldByFriends(s, faction, next)) area.add(next);
  }
  return area;
}

/** Without a capital, supplies come from the largest area the faction still holds. */
function largestArea(w: World, s: GameState, faction: number): Set<number> {
  let largest = new Set<number>();
  const visited = new Set<number>();
  s.owner.forEach((_, province) => {
    if (holderOf(s, province) !== faction + 1 || visited.has(province)) return;
    const area = connected(w, s, faction, [province]);
    for (const at of area) visited.add(at);
    if (area.size > largest.size) largest = area;
  });
  return largest;
}

function isCutOff(w: World, s: GameState, { faction, at }: Corps): boolean {
  // On foreign land a corps is supplied from the provinces next to it.
  const sources = heldByFriends(s, faction, at) ? [at] : (w.graph.neighbours[at] ?? []).filter((next) => heldByFriends(s, faction, next));
  if (sources.length === 0) return true;
  const capital = s.factions[faction]?.capital ?? -1;
  if (holderOf(s, capital) === faction + 1) return !connected(w, s, faction, sources, capital).has(capital);
  const area = largestArea(w, s, faction);
  return !sources.some((source) => area.has(source));
}

const takesPart = (s: GameState, faction: number): boolean =>
  faction === s.player || s.wars.some(({ sides }) => sides.includes(faction)) || s.alliances.some(({ sides }) => sides.includes(faction));

const supply: Rules['supply'] = {
  strain(w, s, corps) {
    if (!takesPart(s, corps.faction)) return null;
    const { supply: numbers, buildings } = w.bundle.balance;
    const neighbours = w.graph.neighbours[corps.at] ?? [];
    const enemies = neighbours.filter((next) => corpsAt(s, next).some((other) => hostile(s, other.faction, corps.faction))).length;
    const surrounded = enemies >= SURROUNDED_FROM && enemies * 2 >= neighbours.length;
    const cutOff = isCutOff(w, s, corps);
    if (!cutOff && !surrounded) return null;
    const fromCutOff = cutOff ? Math.min(numbers.cutOffMax, numbers.cutOffFirst + numbers.cutOffStep * corps.cutOffTurns) : 0;
    const fromEnemies = surrounded ? Math.min(numbers.surroundedMax, numbers.surroundedPerProvince * enemies) : 0;
    const granary = heldByFriends(s, corps.faction, corps.at) && s.buildings[corps.at]?.includes(buildings.granary);
    return { cutOff, surrounded, loss: Math.min(numbers.totalMax, fromCutOff + fromEnemies) * (granary ? numbers.granaryFactor : 1) };
  },

  reinforcement(w, s, corps) {
    const { supply: numbers, cavalryClass } = w.bundle.balance;
    const atHome = s.owner[corps.at] === corps.faction + 1;
    if (!atHome || corps.engaged || !w.rules.recruit.isOpen(w, s, corps.at)) return 0;
    const men = menOf(corps);
    const room = Math.max(0, (friendly(s, corps.faction, s.player) ? numbers.playerSideCap : numbers.computerCap) - men);
    const cavalry = corps.units.reduce((sum, unit) => (unit.class === cavalryClass ? sum + unit.men : sum), 0);
    // Only infantry joins. A corps that rides stays more than half cavalry, so that it does not slow down by itself.
    return cavalry * 2 > men ? Math.min(room, cavalry * 2 - 1 - men) : room;
  },
};
export default supply;
