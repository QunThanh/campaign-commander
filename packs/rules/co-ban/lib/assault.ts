import { bound, countriesAtWar, friendly, hostile } from '../../../../src/core/diplomacy.ts';
import { heldByFriend } from '../../../../src/core/march.ts';
import type { World } from '../../../../src/core/rules.ts';
import { holderOf, type Corps, type GameState, type Order } from '../../../../src/core/state.ts';

// How lords at war gather their corps. A helper of ai.ts, not a rule file: those lie directly in the folder of the pack.

/** How many times stronger than the defence the corps of a lord have to be together. */
const WORTH_IT = 1.15;
/** Provinces a lord thinks about before it leaves every corps to itself. */
const MOST_CONSIDERED = 3;

/** Ids of the corps that stay in the capitals: those with the lowest number of every faction, without those that have engines. */
export function guards(s: GameState): Set<number> {
  const lowest = new Map<number, Corps>();
  for (const corps of s.corps) if (corps.engines === 0 && corps.number < (lowest.get(corps.faction)?.number ?? Infinity)) lowest.set(corps.faction, corps);
  return new Set([...lowest.values()].map((corps) => corps.id));
}

/** A place next to a province to rate corps from that are still somewhere else, so that nobody has to look for a way. Without a stable, which would make their riders stronger: the one in the province itself belongs to those who hold it. */
export function placeBeside(w: World, s: GameState, province: number): number {
  const around = w.graph.neighbours[province] ?? [];
  return around.find((place) => !s.buildings[place]?.includes(w.bundle.balance.buildings.stable)) ?? around[0] ?? province;
}

/** Provinces every lord could attack, in one pass over the map. */
function fronts(w: World, s: GameState, lords: readonly number[]): Map<number, Set<number>> {
  const found = new Map(lords.map((lord) => [lord, new Set<number>()]));
  /** Who may stand in the land of a country. */
  const guests = new Map<number, number[]>();
  /** Answers for the lords in the land of one country about another: asked for every border, while few countries share one. */
  const foes = new Map<number, number[]>();
  const foesAmong = (here: readonly number[], holder: number, other: number): number[] => {
    const key = holder * s.factions.length + other;
    const known = foes.get(key) ?? here.filter((lord) => hostile(s, lord, other));
    foes.set(key, known);
    return known;
  };
  s.owner.forEach((_, province) => {
    const holder = holderOf(s, province) - 1;
    if (holder < 0) return;
    const here = guests.get(holder) ?? lords.filter((lord) => friendly(s, lord, holder));
    guests.set(holder, here);
    if (here.length === 0) return;
    for (const next of w.graph.neighbours[province] ?? []) {
      const other = holderOf(s, next);
      if (other === 0 || other === holder + 1) continue;
      for (const lord of foesAmong(here, holder, other - 1)) found.get(lord)?.add(next);
    }
  });
  return found;
}

/** The next province on the shortest way to a camp beside the goal, from every province of a lord and its friends, through their own land. A camp leads to itself. One search for all corps, since ways take long to find. */
function waysTo(w: World, s: GameState, lord: number, goal: number): Map<number, number> {
  const { neighbours } = w.graph;
  const camps = (neighbours[goal] ?? []).filter((province) => heldByFriend(s, lord, province));
  const found = new Map(camps.map((camp) => [camp, camp]));
  for (const at of found.keys()) for (const next of neighbours[at] ?? []) if (!found.has(next) && heldByFriend(s, lord, next)) found.set(next, at);
  return found;
}

/** How far a corps gets on its way in one turn. Orders are given anew every turn, so nobody has to look for the rest of the way. */
function stageOf(w: World, corps: Corps, ways: ReadonlyMap<number, number>): number | undefined {
  let to = ways.get(corps.at);
  for (let step = w.rules.movement.speed(w, corps); step > 1 && to !== undefined; step--) to = ways.get(to);
  return to;
}

/** Where a corps on its way ends up. */
function campOf(at: number, ways: ReadonlyMap<number, number>): number {
  let camp = at;
  for (let next = ways.get(camp); next !== undefined && next !== camp; next = ways.get(camp)) camp = next;
  return camp;
}

/** What the corps of a lord do about one province, or null when too few of them can get there. */
function gather(w: World, s: GameState, lord: number, army: readonly Corps[], goal: number): Map<number, Order> | null {
  const around = w.graph.neighbours[goal] ?? [];
  const ways = waysTo(w, s, lord, goal);
  const near = army.filter(({ at }) => around.includes(at));
  const coming = army.filter((corps) => !near.includes(corps)).flatMap((corps) => {
    const to = stageOf(w, corps, ways);
    return to === undefined ? [] : [{ corps, to }];
  });
  const { combat } = w.rules;
  const needed = WORTH_IT * combat.defencePower(w, s, goal, [lord]);
  const isEnough = (corps: Corps[]) => corps.length > 0 && combat.attackPower(w, s, corps, goal) > needed;
  // Asked as if everybody had arrived, by the same measure as below: else those who are there could wait for ever.
  if (!isEnough([...near, ...coming.map(({ corps }) => ({ ...corps, at: campOf(corps.at, ways) }))])) return null;
  const isReady = isEnough(near.filter(({ resting }) => !resting));
  const order: Order = isReady ? { type: 'attack', to: goal } : { type: 'defend' };
  return new Map([...near.map(({ id }): [number, Order] => [id, { ...order }]), ...coming.map(({ corps, to }): [number, Order] => [corps.id, { type: 'move', to }])]);
}

/** What the free corps of every lord at war do together against one province, by corps id. Lords without a goal are left out. `isFree`: corps that nothing else keeps busy. */
export function planAssaults(w: World, s: GameState, isFree: (corps: Corps) => boolean): Map<number, Order> {
  const lords = [...countriesAtWar(s)].filter((faction) => s.factions[faction]?.kind === 'major' && !bound(s, faction, s.player));
  const orders = new Map<number, Order>();
  if (lords.length === 0) return orders;
  const armies = new Map(lords.map((lord): [number, Corps[]] => [lord, []]));
  for (const corps of s.corps) if (armies.has(corps.faction) && isFree(corps)) armies.get(corps.faction)?.push(corps);
  const { combat } = w.rules;
  for (const [lord, goals] of fronts(w, s, lords.filter((one) => (armies.get(one)?.length ?? 0) > 0))) {
    const army = armies.get(lord) ?? [];
    const odds = (goal: number) => {
      const at = placeBeside(w, s, goal);
      return combat.attackPower(w, s, army.map((corps) => ({ ...corps, at })), goal) / Math.max(1, combat.defencePower(w, s, goal, [lord]));
    };
    const isCapital = (province: number) => s.factions[holderOf(s, province) - 1]?.capital === province;
    const worthwhile = [...goals].map((goal) => ({ goal, odds: odds(goal) })).filter((one) => one.odds > WORTH_IT)
      .sort((a, b) => Number(isCapital(b.goal)) - Number(isCapital(a.goal)) || b.odds - a.odds || a.goal - b.goal);
    for (const { goal } of worthwhile.slice(0, MOST_CONSIDERED)) {
      const plan = gather(w, s, lord, army, goal);
      if (!plan) continue;
      for (const [id, order] of plan) orders.set(id, order);
      break;
    }
  }
  return orders;
}
