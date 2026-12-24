import type { MapPack, Point } from '../core/packs/types.ts';
import type { OrderItem } from './scene.ts';
import { smooth, walk } from './shapes.ts';

/** Where the ways between neighbours cross the border. */
export class Crossings {
  private readonly map: MapPack;
  private readonly middles = new Map<string, Point>();
  private readonly routes = new WeakMap<OrderItem, Point[]>();

  constructor(map: MapPack) {
    this.map = map;
    for (const { a, b, border } of map.links) {
      const { length, at } = walk(border);
      if (!(length > 0)) continue;
      const { x, y } = at(length / 2);
      this.middles.set(`${a}/${b}`, [x, y]);
      this.middles.set(`${b}/${a}`, [x, y]);
    }
  }

  /** World points an order runs through: middles of provinces, and of the borders in between. */
  routeOf(order: OrderItem): Point[] {
    const known = this.routes.get(order);
    if (known) return known;
    const provinces = order.path.flatMap((index) => this.map.provinces[index] ?? []);
    const route = provinces.flatMap((province, i): Point[] => {
      const crossing = i === 0 ? undefined : this.middles.get(`${provinces[i - 1]?.id}/${province.id}`);
      return crossing ? [crossing, [province.x, province.y]] : [[province.x, province.y]];
    });
    this.routes.set(order, route);
    return route;
  }

  /** The part of the route up to the province before the target, and the rest. */
  split(order: OrderItem): { march: Point[]; last: Point[] } {
    const route = this.routeOf(order);
    const from = order.path.length < 2 ? undefined : this.map.provinces[order.path.at(-2) ?? -1];
    const at = route.findIndex(([x, y]) => x === from?.x && y === from.y);
    return at < 0 ? { march: route, last: [] } : { march: route.slice(0, at + 1), last: route.slice(at) };
  }

  /** Half way along the part of an order up to the next province, on the curve its arrow follows. Null when it leads nowhere. */
  middleOf(order: OrderItem): Point | null {
    const next = this.map.provinces[order.path[1] ?? -1];
    const route = this.routeOf(order);
    const end = next ? route.findIndex(([x, y]) => x === next.x && y === next.y) : -1;
    if (end < 1) return null;
    const { length, at } = walk(smooth(route.slice(0, end + 1)));
    const { x, y } = at(length / 2);
    return [x, y];
  }
}
