import type { Point } from '../../core/packs/types.ts';

/** Where the town of a province stands. `scale`: units of the map for one length of the town, whose wall lies 100 lengths out. */
export interface TownSpot { x: number; y: number; scale: number }

const REACH = 45; // units of the map around the middle of the province
const STEP = 1.5;
const ROOM = 17; // more room than this makes a place no better
const PER_UNIT = 0.22; // how much a place loses for each unit away from the middle
const RADIUS = { least: 3.6, most: 6, share: 0.4 }; // of the wall, by the room there is
const LENGTHS = 100;

/** Whether a point lies in the land that the rings enclose. */
export const isInside = (rings: readonly (readonly Point[])[], x: number, y: number): boolean => rings.reduce((odd, ring) => ring.reduce((now, [ax, ay], i) => {
  const [bx, by] = ring[(i + 1) % ring.length] ?? [ax, ay];
  return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !now : now;
}, odd), false);

/** How far the nearest border is, or 0 as soon as it is sure to be no more than `needed`. */
function roomAt(rings: readonly (readonly Point[])[], x: number, y: number, needed: number): number {
  const enough = needed > 0 ? needed * needed : -1;
  let least = Infinity;
  for (const ring of rings) {
    let from = ring.at(-1);
    for (const to of ring) {
      if (!from) break;
      const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
      const t = Math.max(0, Math.min(1, ((x - from[0]) * dx + (y - from[1]) * dy) / (dx * dx + dy * dy || 1)));
      least = Math.min(least, (x - from[0] - t * dx) ** 2 + (y - from[1] - t * dy) ** 2);
      if (least <= enough) return 0;
      from = to;
    }
  }
  return Math.sqrt(least);
}

/** Places to try, the nearest first, so that the search can stop early. */
const PLACES: readonly { dx: number; dy: number; away: number }[] = (() => {
  const side = Array.from({ length: (REACH * 2) / STEP + 1 }, (_, i) => i * STEP - REACH);
  return side.flatMap((dx) => side.map((dy) => ({ dx, dy, away: Math.hypot(dx, dy) }))).sort((a, b) => a.away - b.away);
})();

/** The middle of a province can lie right at its border, or outside of it, so the town looks for room close by. */
export function townSpot(rings: readonly (readonly Point[])[], [x, y]: Point): TownSpot {
  let best = { x, y, room: 0, score: -Infinity };
  for (const { dx, dy, away } of PLACES) {
    if (ROOM - away * PER_UNIT <= best.score) break;
    const room = roomAt(rings, x + dx, y + dy, best.score + away * PER_UNIT);
    if (room === 0 || !isInside(rings, x + dx, y + dy)) continue;
    const score = Math.min(room, ROOM) - away * PER_UNIT;
    if (score > best.score) best = { x: x + dx, y: y + dy, room, score };
  }
  return { x: best.x, y: best.y, scale: Math.max(RADIUS.least, Math.min(RADIUS.most, best.room * RADIUS.share)) / LENGTHS };
}
