import type { MapPack, SymbolStyle } from '../core/packs/types.ts';
import { placeAt } from '../core/places.ts';
import { toScreen, type Lod, type View } from '../core/view.ts';
import type { Taken } from './labels.ts';
import { colorOf, type Scene } from './scene.ts';

type Context = CanvasRenderingContext2D;

/** What stands for the corps of one side on the far levels, or for a fight. In CSS pixels. */
interface Dot extends Taken { r: number; color: string; isFight: boolean }

const RADIUS = { countries: 3.6, provinces: 4.6 };
const GAP = 2;
const RIM = 2;

/** The room a dot takes above the middle of its place. */
export const dotBox = (level: keyof typeof RADIUS, x: number, y: number): Taken => {
  const r = RADIUS[level];
  return { x, y: y - r * 2, w: (r + RIM) * 2, h: (r + RIM) * 2 };
};
export const dotLevel = (lod: Lod): keyof typeof RADIUS => (lod === 'countries' ? 'countries' : 'provinces');

/** Where the player knows of corps, one dot for each side, and a pair of swords where there was a fight. A "?" has none. */
export function dotsOf(scene: Scene, map: MapPack, style: SymbolStyle, view: View, level: keyof typeof RADIUS): Dot[] {
  const r = RADIUS[level];
  const fights = new Set(scene.fights);
  const isNear = (x: number, y: number) => x > -r * 4 && y > -r * 4 && x < view.w + r * 4 && y < view.h + r * 4;
  const at = (index: number): [number, number] | null => {
    const place = placeAt(map, index);
    const spot = place && toScreen(view, place.x, place.y);
    return spot && isNear(...spot) ? spot : null;
  };
  const swords = scene.fights.flatMap((index): Dot[] => {
    const spot = at(index);
    return spot ? [{ x: spot[0], y: spot[1] - r * 2.4, w: r * 4.2 + RIM, h: r * 4.2 + RIM, r: r * 2.1, color: style.enemyColor, isFight: true }] : [];
  });
  const dots = [...scene.cards].flatMap(([index, items]): Dot[] => {
    const spot = fights.has(index) ? null : at(index);
    if (!spot) return [];
    const relations = [...new Set(items.flatMap(({ men, relation }) => (men === null ? [] : [relation])))];
    return relations.map((relation, i) => ({ ...dotBox(level, spot[0] + i * (r * 2 + GAP), spot[1]), r, color: colorOf(style, relation), isFight: false }));
  });
  return [...dots, ...swords];
}

export function drawDots(context: Context, dots: readonly Dot[]): void {
  for (const { x, y, r, color, isFight } of dots) {
    context.beginPath();
    context.arc(x, y, r, 0, 7);
    context.fillStyle = color;
    context.fill();
    context.strokeStyle = '#fff';
    context.lineWidth = isFight ? 2 : 1.5;
    context.stroke();
    if (isFight) drawSwords(context, x, y, r);
  }
}

function drawSwords(context: Context, x: number, y: number, r: number): void {
  const s = r * 0.55;
  context.lineCap = 'round';
  context.lineWidth = Math.max(1.8, r * 0.2);
  for (const side of [-1, 1]) {
    context.beginPath();
    context.moveTo(x - s * side, y - s);
    context.lineTo(x + s * side, y + s);
    context.moveTo(x + s * side * 0.95, y + s * 0.1);
    context.lineTo(x + s * side * 0.1, y + s * 0.95);
    context.stroke();
  }
}
