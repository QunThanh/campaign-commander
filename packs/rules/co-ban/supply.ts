import { friendly, hostile } from '../../../src/core/diplomacy.ts';
import type { Rules, World } from '../../../src/core/rules.ts';
import { corpsAt, holderOf, type Corps, type GameState } from '../../../src/core/state.ts';

/** Enemy corps next door only surround from this many provinces, when they are at least half of the neighbours and none is held by our side. */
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
    // Land of our own side next door keeps the road open, however many enemies there are.
    const isAlone = !neighbours.some((next) => heldByFriends(s, corps.faction, next));
    const surrounded = isAlone && enemies >= SURROUNDED_FROM && enemies * 2 >= neighbours.length;
    const cutOff = isCutOff(w, s, corps);
    if (!cutOff && !surrounded) return null;
    const fromCutOff = cutOff ? Math.min(numbers.cutOffMax, numbers.cutOffFirst + numbers.cutOffStep * corps.cutOffTurns) : 0;
    const fromEnemies = surrounded ? Math.min(numbers.surroundedMax, numbers.surroundedPerProvince * enemies) : 0;
    const granary = heldByFriends(s, corps.faction, corps.at) && s.buildings[corps.at]?.includes(buildings.granary);
    return { cutOff, surrounded, loss: Math.min(numbers.totalMax, fromCutOff + fromEnemies) * (granary ? numbers.granaryFactor : 1) };
  },
};
export default supply;
