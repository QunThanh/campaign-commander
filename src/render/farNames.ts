import { codeAt } from '../core/packs/raster.ts';
import type { Bundle, Point } from '../core/packs/types.ts';
import { holderOf, type GameState } from '../core/state.ts';
import { boxOf, toScreen, toWorld, type View } from '../core/view.ts';
import type { WidthOf } from './cards.ts';
import { placeLabels, type LabelItem, type Taken } from './labels.ts';

/** A name on the map as it is seen from far away, in CSS pixels. Its `lines` stand around (x, y). */
export interface Spot { text: string; lines: string[]; x: number; y: number; size: number }
interface Named extends LabelItem { lines: string[] }
interface Land { faction: number; name: string; x: number; y: number; area: number }

const PAD = 4;
/** CSS pixels from which the name of a country stays in one line. */
const ONE_LINE = 17;
/** Where a name may go, in shares of its width and height, best first. */
const COUNTRY_PLACES: readonly Point[] = [[0, 0], [0, 0.5], [0, -0.5], [0.25, 0.4], [-0.25, 0.4], [0, 0.9], [0, -0.9], [0.55, 0], [-0.55, 0], [0.5, 0.8], [-0.5, 0.8], [0.5, -0.8], [-0.5, -0.8]];
/** What should be land of the country: the corners, the middle, and half way between them. */
const ALL: readonly Point[] = [-0.5, -0.25, 0, 0.25, 0.5].flatMap((x) => [-0.5, 0, 0.5].map((y): Point => [x, y]));
/** What has to be: most countries are narrower than their name. */
const HEART: readonly Point[] = [[-0.25, 0], [0, 0], [0.25, 0]];

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const spotOf = ({ text, lines, x, y, size }: Named): Spot => ({ text, lines, x, y, size });

const boxes = new WeakMap<Bundle, Point[]>();
/** Width and height of every province, which do not change. */
function sizesOf(bundle: Bundle): Point[] {
  const known = boxes.get(bundle);
  if (known) return known;
  const sizes = bundle.map.provinces.map(({ id }): Point => {
    const [x0, y0, x1, y1] = boxOf((bundle.outlines[id] ?? []).flat()) ?? [0, 0, 0, 0];
    return [x1 - x0, y1 - y0];
  });
  boxes.set(bundle, sizes);
  return sizes;
}

const numbers = new WeakMap<Bundle, Int32Array>();
/** The index of a province by its number in the rasters, or -1. */
function indexesOf(bundle: Bundle): Int32Array {
  const known = numbers.get(bundle);
  if (known) return known;
  const indexes = new Int32Array(65536).fill(-1);
  bundle.map.provinces.forEach(({ px }, i) => (indexes[px] = i));
  numbers.set(bundle, indexes);
  return indexes;
}

/** What every country holds: how much, and the middle of it. The largest first. */
function landsOf(bundle: Bundle, state: GameState): Land[] {
  const sizes = sizesOf(bundle);
  const lands = state.factions.map(({ name }, faction): Land => ({ faction, name, x: 0, y: 0, area: 0 }));
  bundle.map.provinces.forEach(({ x, y }, i) => {
    const land = lands[holderOf(state, i) - 1];
    const [w, h] = sizes[i] ?? [0, 0];
    if (!land) return;
    land.area += w * h;
    land.x += x * w * h;
    land.y += y * w * h;
  });
  return lands.filter(({ area }) => area > 0).map((land) => ({ ...land, x: land.x / land.area, y: land.y / land.area })).sort((a, b) => b.area - a.area);
}

/** Names of countries over the middle of their land, the larger the more of it they hold. Where not even its middle has room on own land there is no name: over that of others it would mislead. */
export function countryNames(bundle: Bundle, state: GameState, view: View, widthOf: WidthOf, taken: readonly Taken[]): Spot[] {
  const indexes = indexesOf(bundle);
  const isOwn = (faction: number, sx: number, sy: number): boolean => {
    const province = indexes[codeAt(bundle.rasters, 'provinces', ...toWorld(view, sx, sy))] ?? -1;
    return province >= 0 && holderOf(state, province) === faction + 1;
  };
  const items = landsOf(bundle, state).flatMap(({ faction, name, x, y, area }, i): Named[] => {
    const size = clamp(Math.sqrt(area) * view.k * 0.13, 13, 30);
    const words = name.split(' ');
    const lines = size < ONE_LINE && words.length > 2 ? [words.slice(0, -1).join(' '), words.at(-1) ?? ''] : [name];
    const [sx, sy] = toScreen(view, x, y);
    const [w, h] = [Math.max(...lines.map((line) => widthOf(line, size))) + PAD, size * lines.length];
    if (sx < -w || sy < -h * 2 || sx > view.w + w || sy > view.h + h * 2) return [];
    const isOver = (samples: readonly Point[]) => ([dx, dy]: Point): boolean => samples.every(([px, py]) => isOwn(faction, sx + dx + px * w, sy + dy + py * h));
    const free = COUNTRY_PLACES.map(([dx, dy]): Point => [dx * w, dy * h]).filter(isOver(HEART));
    const [first, ...others] = [...free.filter(isOver(ALL)), ...free.filter((one) => !isOver(ALL)(one))];
    if (!first) return [];
    return [{ text: name, lines, size, w, h, priority: -i, x: sx + first[0], y: sy + first[1], alternatives: others.map(([dx, dy]) => [dx - first[0], dy - first[1]]) }];
  });
  return placeLabels(items, taken).map(spotOf);
}

const MARGIN = 60;
/** Names of provinces beside their middle, where the dots of corps are. Seats of countries go first. */
export function provinceNames(bundle: Bundle, state: GameState, view: View, widthOf: WidthOf, taken: readonly Taken[]): Spot[] {
  const size = clamp(9 + view.k * 3, 12.5, 15);
  const capitals = new Set(state.factions.flatMap(({ alive, capital }) => (alive ? [capital] : [])));
  const items = bundle.map.provinces.flatMap(({ name, x, y }, i): Named[] => {
    const [sx, sy] = toScreen(view, x, y);
    if (sx < -MARGIN || sy < -MARGIN || sx > view.w + MARGIN || sy > view.h + MARGIN) return [];
    const w = widthOf(name, size) + PAD;
    const side = w / 2 + 9;
    return [{ text: name, lines: [name], size, w, h: size + 1, priority: capitals.has(i) ? 1 : 0, x: sx, y: sy + 7, alternatives: [[0, 8], [0, -31], [side, -15], [-side, -15], [0, 17]] }];
  });
  return placeLabels(items, taken).map(spotOf);
}
