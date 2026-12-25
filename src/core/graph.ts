import type { Link, MapPack } from './packs/types.ts';
import { placeAt } from './places.ts';

export interface Graph {
  /** By province: the provinces next to it by land. */
  neighbours: number[][];
  /** By place, provinces first and then sea zones: where one step leads, by land or by sea. */
  ways: number[][];
  /** By province: the sea zones at its coast. */
  coasts: number[][];
  km(a: number, b: number): number;
}

/** Both ends of every link, by place. */
function connect(ids: readonly string[], links: readonly Link[]): number[][] {
  const indexOf = new Map(ids.map((id, i) => [id, i]));
  const sets = ids.map(() => new Set<number>());
  for (const link of links) {
    const a = indexOf.get(link.a);
    const b = indexOf.get(link.b);
    if (a === undefined || b === undefined || a === b) continue;
    sets[a]?.add(b);
    sets[b]?.add(a);
  }
  return sets.map((set) => [...set].sort((a, b) => a - b));
}

export function buildGraph(map: MapPack): Graph {
  const provinces = map.provinces.map(({ id }) => id);
  const ways = connect([...provinces, ...map.seas.map(({ id }) => id)], [...map.links, ...map.seaLinks]);
  const km = (a: number, b: number): number => {
    const [from, to] = [placeAt(map, a), placeAt(map, b)];
    return from && to ? Math.hypot(from.x - to.x, from.y - to.y) * map.unitKm : Infinity;
  };
  return { neighbours: connect(provinces, map.links), ways, coasts: provinces.map((_, province) => (ways[province] ?? []).filter((next) => next >= provinces.length)), km };
}

/** Binary heap of provinces ordered by cost, then by province so that ties never depend on insertion order. */
class Queue {
  private readonly costs: number[] = [];
  private readonly items: number[] = [];

  push(item: number, cost: number): void {
    const { costs, items } = this;
    let i = items.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      const above = costs[parent] as number;
      if (above < cost || (above === cost && (items[parent] as number) <= item)) break;
      costs[i] = above;
      items[i] = items[parent] as number;
      i = parent;
    }
    costs[i] = cost;
    items[i] = item;
  }

  /** The cheapest province, or -1 when the queue is empty. */
  pop(): number {
    const { costs, items } = this;
    const top = items[0];
    const cost = costs.pop();
    const item = items.pop();
    if (top === undefined || cost === undefined || item === undefined) return -1;
    const size = items.length;
    if (size === 0) return top;
    // Move the last entry down from the top until both children are dearer.
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= size) break;
      const right = child + 1;
      if (right < size && this.before(right, child)) child = right;
      const below = costs[child] as number;
      if (cost < below || (cost === below && item <= (items[child] as number))) break;
      costs[i] = below;
      items[i] = items[child] as number;
      i = child;
    }
    costs[i] = cost;
    items[i] = item;
    return top;
  }

  private before(i: number, j: number): boolean {
    const [a, b] = [this.costs[i] as number, this.costs[j] as number];
    return a < b || (a === b && (this.items[i] as number) < (this.items[j] as number));
  }
}

/** Search notes per place, reused between searches. An entry only counts when its `run` is the current one. */
const notes = { run: 0, seen: new Uint32Array(0), done: new Uint32Array(0), best: new Float64Array(0), previous: new Int32Array(0) };
function startSearch(size: number): typeof notes {
  if (notes.seen.length < size) Object.assign(notes, { run: 0, seen: new Uint32Array(size), done: new Uint32Array(size), best: new Float64Array(size), previous: new Int32Array(size) });
  notes.run++;
  return notes;
}

/** Places from `from` to `to`, both included, or null. `to` may be one that cannot be crossed. `steps` are the places next to each; a step of endless cost is not taken. */
export function findPath(
  steps: readonly (readonly number[])[], from: number, to: number, cost: (a: number, b: number) => number, canLeave: (place: number) => boolean,
): number[] | null {
  const { run, seen, done, best, previous } = startSearch(steps.length);
  const queue = new Queue();
  best[from] = 0;
  seen[from] = run;
  previous[from] = -1;
  queue.push(from, 0);
  for (let at = queue.pop(); at >= 0; at = queue.pop()) {
    if (at === to) break;
    if (done[at] === run) continue;
    done[at] = run;
    if (at !== from && !canLeave(at)) continue;
    const soFar = best[at] as number;
    for (const next of steps[at] ?? []) {
      if (done[next] === run) continue;
      const total = soFar + cost(at, next);
      if (total === Infinity) continue;
      if (seen[next] === run && total >= (best[next] as number)) continue;
      best[next] = total;
      seen[next] = run;
      previous[next] = at;
      queue.push(next, total);
    }
  }
  if (seen[to] !== run) return null;
  const path: number[] = [];
  for (let at = to; at >= 0; at = previous[at] as number) path.push(at);
  return path.reverse();
}
