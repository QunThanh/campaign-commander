import type { MapPack, Point } from '../core/packs/types.ts';
import { placeAt } from '../core/places.ts';
import { middlesOf, type Anchors } from './anchors.ts';
import type { OrderItem } from './scene.ts';
import { smooth, walk, type Walk } from './shapes.ts';

/** The part of the way that is shown while the days of a turn go by: from `from` to `to` along `way`. */
interface Journey { way: Walk; from: number; to: number }
/** Whoever is going to fight stops this share of the last leg before the place. */
const BEFORE_FIGHT = 0.3;

const indexOf = (points: readonly Point[], place: Point | null): number => (place ? points.findIndex(([x, y]) => x === place[0] && y === place[1]) : -1);

/** Where the ways between neighbours cross the border. */
export class Crossings {
  private readonly map: MapPack;
  private readonly anchors: Anchors;
  private readonly middles = new Map<string, Point>();
  private readonly routes = new WeakMap<OrderItem, Point[]>();
  private readonly journeys = new WeakMap<OrderItem, Journey | null>();

  constructor(map: MapPack, anchors: Anchors = middlesOf(map)) {
    this.map = map;
    this.anchors = anchors;
    for (const { a, b, border } of [...map.links, ...map.seaLinks]) {
      const { length, at } = walk(border);
      if (!(length > 0)) continue;
      const { x, y } = at(length / 2);
      this.middles.set(`${a}/${b}`, [x, y]);
      this.middles.set(`${b}/${a}`, [x, y]);
    }
  }

  /** World points an order runs through: the anchors of provinces and sea zones, and the middles of the borders in between. */
  routeOf(order: OrderItem): Point[] {
    const known = this.routes.get(order);
    if (known) return known;
    const places = order.path.flatMap((index) => { const [id, at] = [placeAt(this.map, index)?.id, this.anchors(index)]; return id !== undefined && at ? [{ id, at }] : []; });
    const route = places.flatMap((place, i): Point[] => {
      const crossing = i === 0 ? undefined : this.middles.get(`${places[i - 1]?.id}/${place.id}`);
      return crossing ? [crossing, place.at] : [place.at];
    });
    this.routes.set(order, route);
    return route;
  }

  /** The part of the route up to the last place before the target, and the rest. */
  split(order: OrderItem): { march: Point[]; last: Point[] } {
    const route = this.routeOf(order);
    const from = order.path.length < 2 ? null : this.anchors(order.path.at(-2) ?? -1);
    const at = indexOf(route, from);
    return at < 0 ? { march: route, last: [] } : { march: route.slice(0, at + 1), last: route.slice(at) };
  }

  /** Half way along the part of an order up to the next place, on the curve its arrow follows. Null when it leads nowhere. */
  middleOf(order: OrderItem): Point | null {
    return this.placeOn(order, 0);
  }

  /** Where a corps is shown when `share` of the turn has gone by: from the middle of its arrow to where the turn will take it. */
  placeOn(order: OrderItem, share: number): Point | null {
    const journey = this.journeyOf(order);
    if (!journey) return null;
    const { x, y } = journey.way.at(journey.from + (journey.to - journey.from) * share);
    return [x, y];
  }

  /** Whether the corps gets anywhere this turn. */
  travels(order: OrderItem): boolean {
    const journey = order.type === 'bombard' ? null : this.journeyOf(order);
    return journey !== null && journey.to > journey.from;
  }

  private journeyOf(order: OrderItem): Journey | null {
    const known = this.journeys.get(order);
    if (known !== undefined) return known;
    const journey = this.workOutJourney(order);
    this.journeys.set(order, journey);
    return journey;
  }

  private workOutJourney(order: OrderItem): Journey | null {
    const route = this.routeOf(order);
    const next = this.anchors(order.path[1] ?? -1);
    const nextAt = indexOf(route, next);
    if (nextAt < 1) return null;
    const first = smooth(route.slice(0, nextAt + 1));
    const from = walk(first).length / 2;
    const stop = order.stops.find(({ turn }) => turn === 1);
    const end = order.path.indexOf(stop?.at ?? -1);
    if (!stop || end < 1) return { way: walk(first), from, to: from };
    // The curve bends otherwise when it goes on, so the first leg stays as it is without the rest.
    const whole = smooth(route.slice(0, indexOf(route, this.anchors(stop.at)) + 1));
    const curve = end === 1 ? first : [...first, ...whole.slice(indexOf(whole, next) + 1)];
    const way = walk(curve);
    const willFight = stop.fight || (order.type === 'attack' && end === order.path.length - 1);
    const before = end === 1 ? 0 : walk(curve.slice(0, indexOf(curve, this.anchors(order.path[end - 1] ?? -1)) + 1)).length;
    return { way, from, to: willFight ? way.length - (way.length - before) * BEFORE_FIGHT : way.length };
  }
}
