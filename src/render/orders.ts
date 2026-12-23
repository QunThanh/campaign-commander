import type { Bundle, MapPack, Point, SymbolStyle } from '../core/packs/types.ts';
import { toScreen, type View } from '../core/view.ts';
import { FONT, symbolRadius } from './cards.ts';
import { mix } from './colors.ts';
import type { Taken } from './labels.ts';
import { colorOf, type EdgeItem, type OrderItem, type Scene } from './scene.ts';
import { areaOf, arrowShape, edgeShapes, smooth, walk } from './shapes.ts';

const MAX_EDGES = 400;
const ZOOM_STEP = Math.log(1.18); // border shapes are worked out again once per step of the zoom
const SMALL_ISLAND = 0.25; // share of the main land from which an island gets a border of its own
const TIP_SHARE = 0.86; // an arrow ends just before the middle of its target
const VISIBLE_MARGIN = 60;

type Context = CanvasRenderingContext2D;
interface EdgePaths { moat: Path2D; wall: Path2D }

function trace(target: Context | Path2D, points: readonly Point[]): void {
  points.forEach(([x, y], i) => (i === 0 ? target.moveTo(x, y) : target.lineTo(x, y)));
}

const closed = (points: readonly Point[]): Path2D => {
  const path = new Path2D();
  trace(path, points);
  if (points.length > 0) path.closePath();
  return path;
};

const isVisible = (points: readonly Point[], { w, h }: View): boolean => {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  return Math.max(...xs) > -VISIBLE_MARGIN && Math.min(...xs) < w + VISIBLE_MARGIN && Math.max(...ys) > -VISIBLE_MARGIN && Math.min(...ys) < h + VISIBLE_MARGIN;
};

/** Draws borders with moats or defenders. Their shapes are kept, because working them out takes longer than drawing them. */
export class EdgeLayer {
  private readonly bundle: Bundle;
  private readonly paths = new Map<string, EdgePaths[]>();
  private readonly lands = new Map<number, { rings: Point[][]; size: number }>();

  constructor(bundle: Bundle) {
    this.bundle = bundle;
  }

  draw(context: Context, view: View, dpr: number, edges: readonly EdgeItem[]): void {
    const { style, map } = this.bundle;
    context.save();
    context.setTransform(view.k * dpr, 0, 0, view.k * dpr, -view.x * view.k * dpr, -view.y * view.k * dpr);
    const water = mix(style.river, '#ffffff', 0.35);
    for (const edge of edges) {
      const province = map.provinces[edge.province];
      const { rings, size } = this.landOf(edge.province);
      if (!province || rings.length === 0) continue;
      const [x, y] = toScreen(view, province.x, province.y);
      const reach = size * view.k * 1.5;
      if (x < -reach || y < -reach || x > view.w + reach || y > view.h + reach) continue;
      const wanted = Math.min(Math.max(8.5 / view.k, size * 0.03), size * 0.085);
      const zoom = Math.round(Math.log(wanted) / ZOOM_STEP);
      const step = Math.exp(zoom * ZOOM_STEP);
      for (const paths of this.pathsOf(edge, rings, zoom, step)) drawEdge(context, paths, step, colorOf(style, edge.relation), water);
    }
    context.restore();
  }

  private landOf(index: number): { rings: Point[][]; size: number } {
    const known = this.lands.get(index);
    if (known) return known;
    const all = this.bundle.outlines[this.bundle.map.provinces[index]?.id ?? ''] ?? [];
    const largest = Math.max(0, ...all.map((ring) => Math.abs(areaOf(ring))));
    const land = { rings: all.filter((ring) => Math.abs(areaOf(ring)) > largest * SMALL_ISLAND), size: Math.sqrt(largest) };
    this.lands.set(index, land);
    return land;
  }

  private pathsOf({ province, moat, defended }: EdgeItem, rings: Point[][], zoom: number, step: number): EdgePaths[] {
    const key = `${province}/${zoom}/${moat}/${defended}`;
    const known = this.paths.get(key);
    if (known) return known;
    const made = rings.map((ring) => {
      const shapes = edgeShapes(ring, step, { moat, defended });
      return { moat: closed(shapes.moat), wall: closed(shapes.wall) };
    });
    if (this.paths.size >= MAX_EDGES) this.paths.clear();
    this.paths.set(key, made);
    return made;
  }
}

function drawEdge(context: Context, { moat, wall }: EdgePaths, step: number, color: string, water: string): void {
  const stroke = (path: Path2D, style: string, width: number) => {
    context.strokeStyle = style;
    context.lineWidth = width * step;
    context.stroke(path);
  };
  context.lineJoin = 'round';
  stroke(moat, '#fff', 1.1);
  stroke(moat, color, 0.86);
  stroke(moat, water, 0.46);
  // Right angles stay sharp, narrower ones are cut off.
  context.lineJoin = 'miter';
  context.miterLimit = 1.6;
  stroke(wall, '#fff', 0.62);
  stroke(wall, color, 0.3);
}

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
}

export function drawOrders(context: Context, view: View, { orders }: Scene, crossings: Crossings, style: SymbolStyle): void {
  // Main arrows last, so they lie on top.
  for (const order of [...orders].sort((a, b) => Number(a.isMain) - Number(b.isMain))) {
    const onScreen = (points: Point[]) => points.map(([x, y]) => toScreen(view, x, y));
    if (!isVisible(onScreen(crossings.routeOf(order)), view)) continue;
    const color = colorOf(style, order.relation);
    const { march, last } = crossings.split(order);
    if (order.type === 'bombard') {
      drawShot(context, onScreen(crossings.routeOf(order)), symbolRadius(view.k), color);
      continue;
    }
    if (order.type === 'move') {
      drawMarch(context, onScreen(crossings.routeOf(order)), view.k, color);
      continue;
    }
    if (march.length > 1) drawMarch(context, onScreen(march), view.k, color);
    drawArrow(context, onScreen(last), view.k, color, order.isMain);
  }
}

function drawArrow(context: Context, points: Point[], k: number, color: string, isMain: boolean): void {
  const [end, before] = [points.at(-1), points.at(-2)];
  if (!end || !before) return;
  const tip: Point = [before[0] + (end[0] - before[0]) * TIP_SHARE, before[1] + (end[1] - before[1]) * TIP_SHARE];
  const line = [...points.slice(0, -1), tip];
  const wanted = Math.max(isMain ? 22 : 15, symbolRadius(k) * (isMain ? 1.3 : 0.8));
  const shape = arrowShape(line, Math.min(wanted, walk(line).length * (isMain ? 0.44 : 0.3)), isMain);
  if (shape.length === 0) return;
  context.beginPath();
  trace(context, shape);
  context.closePath();
  context.lineJoin = 'round';
  context.strokeStyle = '#fff';
  context.lineWidth = 3;
  context.stroke();
  context.fillStyle = color;
  context.fill();
}

/** Dashes with a small head: a march over land that is not fought for. */
function drawMarch(context: Context, points: Point[], k: number, color: string): void {
  const { length, at } = walk(smooth(points));
  const width = Math.max(6.5, symbolRadius(k) * 0.3);
  if (length < width * 2) return;
  const line = Array.from({ length: 50 }, (_, i): Point => {
    const { x, y } = at(((length - width) * i) / 49);
    return [x, y];
  });
  context.save();
  context.lineCap = context.lineJoin = 'round';
  context.beginPath();
  trace(context, line);
  context.strokeStyle = '#fff';
  context.lineWidth = width * 0.95;
  context.stroke();
  context.strokeStyle = color;
  context.lineWidth = width * 0.5;
  context.setLineDash([width * 1.3, width * 1.05]);
  context.stroke();
  context.setLineDash([]);
  const { x, y, angle } = at(length);
  context.translate(x, y);
  context.rotate(angle);
  context.beginPath();
  trace(context, [[0, 0], [-width * 2, -width * 1.15], [-width * 1.5, 0], [-width * 2, width * 1.15]]);
  context.closePath();
  context.fillStyle = color;
  context.fill();
  context.strokeStyle = '#fff';
  context.lineWidth = width * 0.25;
  context.stroke();
  context.restore();
}

/** A bent dashed line that ends in a burst just before the target. */
function drawShot(context: Context, points: Point[], radius: number, color: string): void {
  const [from, to] = [points[0], points.at(-1)];
  if (!from || !to) return;
  const middle: Point = [(from[0] + to[0]) / 2 + (to[1] - from[1]) * 0.18, (from[1] + to[1]) / 2 - (to[0] - from[0]) * 0.18];
  const { length, at } = walk(smooth([from, middle, to]));
  const burst = Math.max(9, radius * 0.7);
  const end = Math.max(0, length - radius - burst);
  const line = Array.from({ length: 40 }, (_, i): Point => {
    const { x, y } = at((end * i) / 39);
    return [x, y];
  });
  context.save();
  context.lineCap = 'round';
  context.setLineDash([8, 6]);
  for (const [stroke, width] of [['#fff', 4.5], [color, 2.2]] as const) {
    context.beginPath();
    trace(context, line);
    context.strokeStyle = stroke;
    context.lineWidth = width;
    context.stroke();
  }
  context.restore();
  const { x, y } = at(end);
  context.beginPath();
  trace(context, Array.from({ length: 16 }, (_, i): Point => {
    const size = i % 2 === 0 ? burst : burst / 2;
    return [x + Math.cos((i * Math.PI) / 8) * size, y + Math.sin((i * Math.PI) / 8) * size];
  }));
  context.closePath();
  context.fillStyle = color;
  context.fill();
  context.strokeStyle = '#fff';
  context.lineWidth = 1.6;
  context.stroke();
}

/** Two crossed strokes: a fight. */
export function drawFight(context: Context, x: number, y: number, size: number, color: string): void {
  context.lineCap = 'round';
  for (const [stroke, width] of [['#fff', 0.5], [color, 0.24]] as const) {
    context.beginPath();
    trace(context, [[x - size * 0.7, y - size * 0.7], [x + size * 0.7, y + size * 0.7]]);
    trace(context, [[x + size * 0.7, y - size * 0.7], [x - size * 0.7, y + size * 0.7]]);
    context.strokeStyle = stroke;
    context.lineWidth = size * width;
    context.stroke();
  }
}

/** Numbers of turns along the way, and fights of the last turn. Returns the places they take up. */
export function drawMarks(context: Context, view: View, { orders, fights }: Scene, map: MapPack, style: SymbolStyle): Taken[] {
  const radius = symbolRadius(view.k);
  const taken: Taken[] = [];
  const place = (index: number): Point | null => {
    const province = map.provinces[index];
    const [x, y] = province ? toScreen(view, province.x, province.y) : [NaN, NaN];
    return x > -VISIBLE_MARGIN && y > -VISIBLE_MARGIN && x < view.w + VISIBLE_MARGIN && y < view.h + VISIBLE_MARGIN ? [x, y] : null;
  };
  const numbered = new Set<string>();
  for (const { stops, turns, relation } of orders) {
    if (turns <= 1 && !stops.some((stop) => stop.fight)) continue;
    const color = colorOf(style, relation);
    for (const { at, turn, fight } of stops) {
      const found = place(at);
      const key = `${at}/${turn}`;
      if (!found || numbered.has(key)) continue;
      numbered.add(key);
      const [x, y] = [found[0] - radius - 15, found[1] + 3];
      context.beginPath();
      context.arc(x, y, 10.5, 0, 7);
      context.fillStyle = fight ? color : '#fff';
      context.fill();
      context.strokeStyle = fight ? '#fff' : color;
      context.lineWidth = 2.4;
      context.stroke();
      context.fillStyle = fight ? '#fff' : color;
      context.font = `700 15px ${FONT}`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(String(turn), x, y + 0.8);
      if (fight) drawFight(context, x - 19, y, 6, color);
      taken.push({ x, y, w: 22, h: 22 });
    }
  }
  for (const index of fights) {
    const found = place(index);
    if (!found) continue;
    const [x, y] = [found[0] + radius + 14, found[1] + 4];
    drawFight(context, x, y, 9, style.enemyColor);
    taken.push({ x, y, w: 18, h: 18 });
  }
  return taken;
}

/** What is left of a damaged wall, below its symbol. */
export function drawWallBar(context: Context, x: number, y: number, k: number, wall: number, color: string): void {
  const width = Math.max(26, symbolRadius(k) * 2.2);
  context.fillStyle = '#fff';
  context.fillRect(x - width / 2 - 1.5, y - 1.5, width + 3, 8);
  context.fillStyle = '#c9c6bc';
  context.fillRect(x - width / 2, y, width, 5);
  context.fillStyle = color;
  context.fillRect(x - width / 2, y, (width * Math.max(0, wall)) / 100, 5);
}
