import { cutOf } from '../../../src/core/boons.ts';
import { friendly, hostile } from '../../../src/core/diplomacy.ts';
import { enemyAt, hasPort } from '../../../src/core/march.ts';
import type { Rules, World } from '../../../src/core/rules.ts';
import { corpsAt, holderOf, isSea, type Corps, type GameState } from '../../../src/core/state.ts';

/** Enemy corps next door only surround from this many provinces, when they are at least half of the neighbours and none is held by our side. */
const SURROUNDED_FROM = 2;

const heldByFriends = (s: GameState, faction: number, province: number): boolean => {
  const holder = holderOf(s, province);
  return holder > 0 && friendly(s, faction, holder - 1);
};

/** Land connected to `source` through provinces of the faction and its allies. */
function landAround(w: World, s: GameState, faction: number, source: number): Set<number> {
  const area = new Set([source]);
  for (const at of area) for (const next of w.graph.neighbours[at] ?? []) if (!area.has(next) && heldByFriends(s, faction, next)) area.add(next);
  return area;
}

/** Whether supplies get from one of the `sources` to a goal: through land of our side, and over zones without enemies to a port of our side. */
function isSupplied(w: World, s: GameState, faction: number, sources: number[], isGoal: (province: number) => boolean): boolean {
  const canGo = (from: number, to: number) => {
    if (isSea(s, to)) return !enemyAt(s, faction, to);
    return heldByFriends(s, faction, to) && (!isSea(s, from) || hasPort(w, s, to));
  };
  const seen = new Set(sources);
  for (const at of seen) {
    if (isGoal(at)) return true;
    for (const next of w.graph.ways[at] ?? []) if (!seen.has(next) && canGo(at, next)) seen.add(next);
  }
  return false;
}

/** Without a capital, supplies come from the largest area the faction still holds. */
function largestArea(w: World, s: GameState, faction: number): Set<number> {
  let largest = new Set<number>();
  const visited = new Set<number>();
  s.owner.forEach((_, province) => {
    if (holderOf(s, province) !== faction + 1 || visited.has(province)) return;
    const area = landAround(w, s, faction, province);
    for (const at of area) visited.add(at);
    if (area.size > largest.size) largest = area;
  });
  return largest;
}

function isCutOff(w: World, s: GameState, { faction, at }: Corps): boolean {
  // On foreign land a corps is supplied from what is next to it: provinces of our side, and the sea.
  const sources = heldByFriends(s, faction, at) ? [at] : (w.graph.ways[at] ?? []).filter((next) => (isSea(s, next) ? !enemyAt(s, faction, next) : heldByFriends(s, faction, next)));
  if (sources.length === 0) return true;
  const capital = s.factions[faction]?.capital ?? -1;
  if (holderOf(s, capital) === faction + 1) return !isSupplied(w, s, faction, sources, (province) => province === capital);
  const area = largestArea(w, s, faction);
  return !isSupplied(w, s, faction, sources, (province) => area.has(province));
}

const takesPart = (s: GameState, faction: number): boolean =>
  faction === s.player || s.wars.some(({ sides }) => sides.includes(faction)) || s.alliances.some(({ sides }) => sides.includes(faction));

const supply: Rules['supply'] = {
  strain(w, s, corps) {
    // Ships carry what they need, and can go anywhere.
    if (isSea(s, corps.at) || !takesPart(s, corps.faction)) return null;
    const { supply: numbers } = w.bundle.balance;
    const neighbours = w.graph.neighbours[corps.at] ?? [];
    const enemies = neighbours.filter((next) => corpsAt(s, next).some((other) => hostile(s, other.faction, corps.faction))).length;
    // Land of our own side next door keeps the road open, however many enemies there are.
    const isAlone = !neighbours.some((next) => heldByFriends(s, corps.faction, next));
    const surrounded = isAlone && enemies >= SURROUNDED_FROM && enemies * 2 >= neighbours.length;
    const cutOff = isCutOff(w, s, corps);
    if (!cutOff && !surrounded) return null;
    const fromCutOff = cutOff ? Math.min(numbers.cutOffMax, numbers.cutOffFirst + numbers.cutOffStep * corps.cutOffTurns) : 0;
    const fromEnemies = surrounded ? Math.min(numbers.surroundedMax, numbers.surroundedPerProvince * enemies) : 0;
    return { cutOff, surrounded, loss: Math.min(numbers.totalMax, fromCutOff + fromEnemies) * cutOf(w, s, corps.faction, 'hunger') };
  },
};
export default supply;
