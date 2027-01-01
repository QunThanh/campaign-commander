import { isHeld } from '../core/commands.ts';
import { friendly, relationOf, type Relation } from '../core/diplomacy.ts';
import { eraBehind } from '../core/eras.ts';
import { rankOf } from '../core/experience.ts';
import { planOf, type Stop } from '../core/march.ts';
import type { Balance, Bundle, SymbolStyle } from '../core/packs/types.ts';
import type { Strain, World } from '../core/rules.ts';
import { sightOf } from '../core/sight.ts';
import { corpsAt, holderOf, isSea, menOf, withCorpsIndex, type Corps, type GameState, type TurnEvent, type Unit } from '../core/state.ts';

export interface CardItem {
  /** Only for corps the player sees fully; null for the total of a foreign country and for "?". */
  corps: number | null;
  /** The province or sea zone it stands in. */
  province: number;
  relation: Relation;
  number: number | null;
  men: number | null;
  /** "class-era" of the symbols pack; null for "?". */
  image: string | null;
  /** Ranks reached, 0 for none. Not told of foreign corps. */
  rank: number;
  /** Own and allied corps only. */
  strain: Strain | null;
  /** A "?" too far away to matter: drawn at the near zoom level only. */
  far: boolean;
  /** On ships. False for "?", which does not tell whether anybody is there. */
  atSea: boolean;
}

/** A border drawn as a moat or as a defended line. */
export interface EdgeItem { province: number; relation: Relation; moat: boolean; defended: boolean }
export interface OrderItem {
  corps: number;
  relation: Relation;
  type: 'attack' | 'move' | 'bombard';
  /** Provinces and sea zones from where the corps stands to its target. */
  path: number[];
  stops: Stop[];
  turns: number;
  /** Engines that hold their fire until the wall is whole again. */
  waits: boolean;
  /** The largest corps among those with the same target. */
  isMain: boolean;
  men: number;
}

/** What the player may know of a town. What is hidden is not in here at all. `work`: what the player is building. `wall`: 0 to 100. */
export interface TownItem { buildings: readonly string[]; isHidden: boolean; work: string | null; wall: number; people: number }

/** What there is to draw for one state, worked out once per change. It holds nothing the player may not know. */
export interface Scene {
  /** By province or sea zone. */
  cards: Map<number, CardItem[]>;
  /** What each country is to the player, by faction index. */
  relations: Relation[];
  /** Provinces with a symbol in the middle, which cards have to stay above. */
  raised: ReadonlySet<number>;
  edges: EdgeItem[];
  /** Own and allied corps only. */
  orders: OrderItem[];
  /** Provinces and sea zones that saw a fight in the last turn. */
  fights: number[];
  /** What is left of damaged walls, by province. */
  walls: Map<number, number>;
  /** Provinces where the player is building something, and own ones that riot. */
  works: ReadonlySet<number>;
  riots: ReadonlySet<number>;
  /** Worked out when asked for, as only few towns are in the window. */
  townOf: (province: number) => TownItem;
  /** In the province with most of them; at least 1. */
  mostPeople: number;
}

export function colorOf(style: SymbolStyle, relation: Relation): string {
  return { self: style.clothColor, ally: style.allyColor, enemy: style.enemyColor, other: style.ink }[relation];
}

/** Which of several classes of one era stands for a corps: those without a part of their own first, levies last. */
function precedenceOf({ cavalryClass, siegeClass, regularClass, levyClass }: Balance, unitClass: string): number {
  return [cavalryClass, siegeClass, regularClass, levyClass].indexOf(unitClass);
}

/** The picture of the engines when there are any, else of the newest unit. */
export function imageOf(bundle: Bundle, units: readonly Unit[], hasEngines = false): string | null {
  const { balance } = bundle;
  if (hasEngines) return `${balance.siegeClass}-${eraBehind(bundle, 0)}`;
  const [best] = [...units].sort((a, b) => a.lag - b.lag || precedenceOf(balance, a.class) - precedenceOf(balance, b.class));
  const era = best && eraBehind(bundle, best.lag);
  return era ? `${best.class}-${era}` : null;
}

function orderOf(world: World, state: GameState, relation: Relation, corps: Corps): OrderItem | null {
  const { order } = corps;
  const about = { corps: corps.id, relation, waits: false, isMain: false, men: menOf(corps) };
  if (order?.type === 'bombard') return { ...about, type: 'bombard', path: [corps.at, order.to], stops: [], turns: 1, waits: order.waits === true };
  if (order?.type !== 'attack' && order?.type !== 'move') return null;
  const plan = planOf(world, state, corps);
  return plan && { ...about, ...plan, type: order.type };
}

function markMain(orders: OrderItem[]): void {
  const largest = new Map<string, OrderItem>();
  for (const order of orders) {
    const key = `${order.type}/${order.path.at(-1)}`;
    if (order.men > (largest.get(key)?.men ?? -1)) largest.set(key, order);
  }
  for (const order of largest.values()) order.isMain = true;
}

/** A corps the player may know everything about. */
export function singleCard(world: World, state: GameState, corps: Corps): CardItem {
  const { bundle, rules } = world;
  return {
    corps: corps.id, province: corps.at, relation: relationOf(state, corps.faction), number: corps.number, men: menOf(corps), image: imageOf(bundle, corps.units, corps.engines > 0), rank: rankOf(bundle.balance, corps),
    strain: rules.supply.strain(world, state, corps), far: false, atSea: isSea(state, corps.at),
  };
}

/** Several corps of one side in a place: how many men, but not which corps. */
export function totalCard({ bundle }: World, state: GameState, place: number, faction: number, corps: readonly Corps[]): CardItem {
  return {
    corps: null, province: place, relation: relationOf(state, faction), number: null, men: corps.reduce((sum, one) => sum + menOf(one), 0),
    image: imageOf(bundle, corps.flatMap((one) => one.units), corps.length > 0 && corps.every((one) => one.engines > 0)), rank: 0, strain: null, far: false, atSea: isSea(state, place),
  };
}

/** The "?" of a place out of sight. */
export const unknownCard = (place: number, relation: Relation, far: boolean): CardItem =>
  ({ corps: null, province: place, relation, number: null, men: null, image: null, rank: 0, strain: null, far, atSea: false });

export const RELATION_ORDER: readonly Relation[] = ['self', 'ally', 'enemy', 'other'];

export function sceneOf(world: World, state: GameState, events: readonly TurnEvent[]): Scene {
  return withCorpsIndex(state, () => {
    const { bundle, graph, rules } = world;
    const relations = state.factions.map((_, i) => relationOf(state, i));
    const relation = (faction: number): Relation => relations[faction] ?? 'other';
    const isOurs = (corps: Corps) => relation(corps.faction) === 'self' || relation(corps.faction) === 'ally';
    const middle = new Set(bundle.units.buildings.flatMap(({ id, showAt }) => (showAt === 'mid' ? [id] : [])));

    const single = (corps: Corps) => singleCard(world, state, corps);
    const total = (province: number, faction: number, corps: readonly Corps[]) => totalCard(world, state, province, faction, corps);
    const unknown = unknownCard;

    /** One card for each foreign country with corps there. */
    const totalsOf = (place: number, here: readonly Corps[]): CardItem[] => {
      const others = here.filter((corps) => !isOurs(corps));
      const factions = [...new Set(others.map((corps) => corps.faction))].sort((a, b) => RELATION_ORDER.indexOf(relation(a)) - RELATION_ORDER.indexOf(relation(b)) || a - b);
      return factions.map((faction) => total(place, faction, others.filter((corps) => corps.faction === faction)));
    };

    const cardsOf = (province: number): CardItem[] => {
      const here = corpsAt(state, province);
      const holder = holderOf(state, province);
      const seen = here.length > 0 || holder > 0 ? rules.vision.sees(world, state, state.player, province) : 'all';
      const cards = here.filter(isOurs).map(single);
      if (seen === 'nothing' && holder > 0) {
        const isNextDoor = (graph.neighbours[province] ?? []).some((next) => holderOf(state, next) === state.player + 1);
        return [...cards, unknown(province, relation(holder - 1), !isNextDoor)];
      }
      if (seen === 'nothing') return cards;
      return [...cards, ...totalsOf(province, here)];
    };

    /** Zones out of sight all look the same, with or without somebody in them. */
    const cardsInZone = (zone: number): CardItem[] => {
      const here = corpsAt(state, zone);
      const cards = here.filter(isOurs).map(single);
      const isSeen = rules.vision.sees(world, state, state.player, zone) !== 'nothing';
      return [...cards, ...(isSeen ? totalsOf(zone, here) : [unknown(zone, 'other', true)])];
    };

    const isDefended = (province: number, holder: number): boolean => {
      const defenders = corpsAt(state, province).filter(({ faction, order }) =>
        (order?.type === 'defend' || order?.type === 'merge') && holder > 0 && friendly(state, faction, holder - 1));
      return defenders.some(isOurs) || (defenders.length > 0 && rules.vision.sees(world, state, state.player, province) !== 'nothing');
    };
    const orders = state.corps.filter(isOurs).flatMap((corps) => orderOf(world, state, relation(corps.faction), corps) ?? []);
    markMain(orders);
    const fights = new Set(events.flatMap((event) => {
      if (!('factions' in event)) return [];
      const isWitnessed = event.factions.includes(state.player) || rules.vision.sees(world, state, state.player, event.province) !== 'nothing';
      return isWitnessed ? [event.province] : [];
    }));

    const { wall: wallId, moat: moatId } = bundle.balance.buildings;
    const edges: EdgeItem[] = [];
    const walls = new Map<number, number>();
    const cards = new Map<number, CardItem[]>();
    const raised = new Set<number>();
    const sight = sightOf(world, state, state.player);
    const townOf = (province: number): TownItem => ({
      buildings: sight.knownBuildings(province), isHidden: !sight.knowsTown(province),
      work: isHeld(state, province) ? (state.works[province]?.building ?? null) : null, wall: state.wall[province] ?? 0, people: state.people[province] ?? 0,
    });
    const mostPeople = state.people.reduce((most, people) => Math.max(most, people), 1);
    state.owner.forEach((_, province) => {
      const found = cardsOf(province);
      if (found.length > 0) cards.set(province, found);
      if (sight.knownBuildings(province).some((id) => middle.has(id))) raised.add(province);

      const holder = holderOf(state, province);
      const [moat, defended] = [state.buildings[province]?.includes(moatId) ?? false, isDefended(province, holder)];
      if (moat || defended) edges.push({ province, relation: holder > 0 ? relation(holder - 1) : 'other', moat, defended });
      const wall = state.wall[province] ?? 0;
      if (state.buildings[province]?.includes(wallId) && wall < 100) walls.set(province, wall);
    });
    bundle.map.seas.forEach((_, i) => {
      const zone = state.owner.length + i;
      const found = cardsInZone(zone);
      if (found.length > 0) cards.set(zone, found);
    });
    const works = new Set<number>();
    const riots = new Set<number>();
    state.owner.forEach((owner, province) => {
      if (state.works[province] && isHeld(state, province)) works.add(province);
      if (owner === state.player + 1 && rules.stability.isRioting(world, state, province)) riots.add(province);
    });
    return { cards, relations, raised, edges, orders, fights: [...fights], walls, works, riots, townOf, mostPeople };
  });
}
