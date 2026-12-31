import type { Point } from '../../core/packs/types.ts';

/** `size` in CSS pixels. A seat has a dot, and its name stands beside it; other names lie on their point. */
export interface Label { text: string; x: number; y: number; size: number; isSeat: boolean }
/** Where a name is written, its size in units of the map, and where its dot is. */
export interface Placed { text: string; x: number; y: number; size: number; seat: Point | null }

/** Widths and heights of letters, and the free space around a dot, by the size of the letters or in pixels. */
const LETTER = { width: 0.47, height: 1.15, gap: 0.95 };
const DOT = { beside: 7, room: 8 };

interface Taken { x: number; y: number; w: number; h: number }

/** The first names go first. One that finds no free place is left out until there is more room. `unit` is how much of the map one pixel shows. */
export function namesOnMap(labels: readonly Label[], unit: number): Placed[] {
  const taken: Taken[] = [];
  const meets = (one: Taken): boolean => taken.some((other) => Math.abs(other.x - one.x) < (other.w + one.w) / 2 && Math.abs(other.y - one.y) < (other.h + one.h) / 2);
  return labels.flatMap(({ text, x, y, size, isSeat }) => {
    const [w, h] = [text.length * size * LETTER.width * unit, size * LETTER.height * unit];
    const [gap, side] = [size * LETTER.gap * unit, w / 2 + DOT.beside * unit];
    const places: Point[] = isSeat ? [[0, -gap], [0, gap], [side, 0], [-side, 0]] : [[0, 0]];
    const dot: Taken = { x, y, w: DOT.room * unit, h: DOT.room * unit };
    if (isSeat && meets(dot)) return [];
    const free = places.map(([dx, dy]): Taken => ({ x: x + dx, y: y + dy, w, h })).find((one) => !meets(one));
    if (!free) return [];
    taken.push(free, ...(isSeat ? [dot] : []));
    return [{ text, x: free.x, y: free.y, size: size * unit, seat: isSeat ? [x, y] : null }];
  });
}
