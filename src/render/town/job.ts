import { codeAt } from '../../core/packs/raster.ts';
import type { Bundle, Point } from '../../core/packs/types.ts';
import type { LandInput } from './land.ts';
import type { PlanInput } from './plan.ts';
import type { TownSpot } from './spot.ts';

/** Where a port lies, in lengths of the town, and the way straight out to sea from there. */
export interface Harbour { at: Point; angle: number }

const DIRECTIONS = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);
const OUT = [1.5, 3, 5, 8]; // units of the map that have to be water
const WATER_STEP = 14; // lengths between two points of a river
const WATER_REACH = 800;

export const toTown = ({ x, y, scale }: TownSpot, [px, py]: Point): Point => [(px - x) / scale, (py - y) / scale];

/** The point of the coast nearest to the town, null without one. */
export function harbourOf({ rasters }: Pick<Bundle, 'rasters'>, rings: readonly (readonly Point[])[], spot: TownSpot): Harbour | null {
  const isSea = (x: number, y: number) => codeAt(rasters, 'base', x, y) === 0 && codeAt(rasters, 'provinces', x, y) === 0;
  const openAt = ([x, y]: Point) => DIRECTIONS.filter((angle) => OUT.every((away) => isSea(x + Math.cos(angle) * away, y + Math.sin(angle) * away)));
  const points = rings.flat().sort((a, b) => Math.hypot(a[0] - spot.x, a[1] - spot.y) - Math.hypot(b[0] - spot.x, b[1] - spot.y));
  for (const point of points) {
    const open = openAt(point);
    if (open.length === 0) continue;
    // Of all directions that lead to open water the middle one is straight out.
    const sum = (part: (angle: number) => number) => open.reduce((all, angle) => all + part(angle), 0);
    return { at: toTown(spot, point), angle: Math.atan2(sum(Math.sin), sum(Math.cos)) };
  }
  return null;
}

const watersAt = (rivers: LandInput['rivers'], spot: TownSpot): Point[] => rivers.flatMap(({ lines }) => lines.flatMap((line) => line.flatMap(([x, y], i): Point[] => {
  const to = line[i + 1];
  if (!to) return [];
  const steps = Math.ceil(Math.hypot(to[0] - x, to[1] - y) / (spot.scale * WATER_STEP));
  return Array.from({ length: steps }, (_, n) => toTown(spot, [x + ((to[0] - x) * n) / steps, y + ((to[1] - y) * n) / steps]));
}))).filter(([x, y]) => Math.hypot(x, y) < WATER_REACH);

/** Everything `planTown` asks for, from the land of the whole map. `rings` are the border in units of the map. */
export const planInput = (rivers: LandInput['rivers'], height: PlanInput['height'], town: { id: string; spot: TownSpot; rings: readonly (readonly Point[])[]; harbour: Point | null; hasFarm: boolean }): PlanInput => {
  const { id, spot, rings, harbour, hasFarm } = town;
  return { id, harbour, hasFarm, rings: rings.map((ring) => ring.map((point) => toTown(spot, point))), waters: watersAt(rivers, spot), height: (x, y) => height(spot.x + x * spot.scale, spot.y + y * spot.scale) };
};
