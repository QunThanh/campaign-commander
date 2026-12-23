/** A label centred on (x, y) in screen pixels. */
export interface LabelItem {
  text: string; x: number; y: number; w: number; h: number; priority: number; size: number; color?: string;
  /** Offsets from (x, y) to try, in order, when the first position is taken. */
  alternatives?: [number, number][];
}

const CELL = 64;
/** Far beyond any screen. Larger or non-finite positions would make the cell loops endless. */
const FARTHEST = 1e6;
const isUsable = ({ x, y, w, h }: Taken): boolean => [x, y, w, h].every((value) => Math.abs(value) < FARTHEST);

/** A rectangle by its centre. */
export interface Taken { x: number; y: number; w: number; h: number }

/** Keeps labels from covering each other or what is already there: higher priority first, then list order. */
export function placeLabels<T extends LabelItem>(items: T[], taken: readonly Taken[] = []): T[] {
  const cells = new Map<string, Taken[]>();
  const placed: T[] = [];
  const overlaps = (a: Taken, b: Taken) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;

  const cellsOf = (item: Taken): string[] => {
    const keys: string[] = [];
    for (let cx = Math.floor((item.x - item.w / 2) / CELL); cx <= Math.floor((item.x + item.w / 2) / CELL); cx++) {
      for (let cy = Math.floor((item.y - item.h / 2) / CELL); cy <= Math.floor((item.y + item.h / 2) / CELL); cy++) keys.push(`${cx},${cy}`);
    }
    return keys;
  };

  const occupy = (item: Taken, keys: string[]) => {
    for (const key of keys) {
      const list = cells.get(key);
      if (list) list.push(item);
      if (!list) cells.set(key, [item]);
    }
  };
  for (const item of taken.filter(isUsable)) occupy(item, cellsOf(item));

  for (const item of items.filter(isUsable).sort((a, b) => b.priority - a.priority)) {
    for (const [dx, dy] of [[0, 0] as [number, number], ...(item.alternatives ?? [])]) {
      const candidate = dx === 0 && dy === 0 ? item : { ...item, x: item.x + dx, y: item.y + dy };
      const keys = cellsOf(candidate);
      if (keys.some((key) => cells.get(key)?.some((other) => overlaps(candidate, other)))) continue;
      placed.push(candidate);
      occupy(candidate, keys);
      break;
    }
  }
  return placed;
}
