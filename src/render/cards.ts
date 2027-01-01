import type { Relation } from '../core/diplomacy.ts';
import type { Box, Bundle, Point, SizeMark } from '../core/packs/types.ts';
import { isDetailed, isFar, lodOf, toScreen, type View } from '../core/view.ts';
import { middlesOf, type Anchors } from './anchors.ts';
import type { Crossings } from './crossings.ts';
import type { CardItem, Scene } from './scene.ts';

export const FONT = '"Saira Condensed", "Arial Narrow", sans-serif';
const SMALL_BELOW = 1.1; // pixels per unit
const GAP = 6;
const REACH = 3; // CSS pixels around a card that still pick it
const MARGIN = 120;

export type WidthOf = (text: string, size: number) => number;

/** A card on the screen, in CSS pixels. The frame stands around (cx, cy), `size` sets the scale of all parts. */
export interface CardBox {
  corps: number | null; province: number; x: number; y: number; w: number; h: number;
  cx: number; cy: number; size: number; tabW: number; menW: number; item: CardItem;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
/** Half the size of the main symbol in a province. */
export const symbolRadius = (k: number): number => clamp(k * 3.2, 7, 30);

/** The sign for a number of men. */
export const markOf = (marks: readonly SizeMark[], men: number): string => marks.findLast(({ from }) => men >= from)?.mark ?? '';

/** Shares of the size of a card: width, height and picture of the frame, and the room its tips leave to the ribbon. */
const FRAMES: Record<Relation, { w: number; h: number; image: number; tuck: number }> = {
  self: { w: 1.44, h: 0.96, image: 0.88, tuck: 0 },
  ally: { w: 1, h: 1, image: 0.83, tuck: 0 },
  enemy: { w: 1.48, h: 1.48, image: 0.79, tuck: 0.1 },
  other: { w: 1.3, h: 1.3, image: 0.81, tuck: 0.06 },
};
const PAD = 0.14;
const TAIL = 0.13;
const LEFT_END = 0.24;
const RANK_WIDTH = 0.42;
/** How far a ship reaches beyond its plate: behind it, before it, and from the middle of the frame down to the keel. */
const SHIP = { stern: 0.44, bow: 0.58, keel: 0.96 };

export interface CardLayout {
  size: number; line: number; frameW: number; frameH: number; imageSize: number; bandH: number; notch: number;
  name: string; nameSize: number; tabW: number; tabH: number;
  men: string; menSize: number; textH: number;
  /** From the right side of the frame to the middle of the men. */
  strengthAt: number;
  /** From the left side of the frame to the middle of the rank. */
  rankAt: number;
  left: number; right: number;
  /** What the ship adds behind and before the plate and below the frame; 0 on land. */
  stern: number; bow: number; keel: number;
}

/** Sizes of all parts of a card. */
export function cardLayout({ size, tabW, menW, item }: Pick<CardBox, 'size' | 'tabW' | 'menW' | 'item'>): CardLayout {
  const { w, h, image, tuck } = FRAMES[item.relation];
  const textH = textHeight(size);
  const strengthW = Math.max(menW, textH * 1.7);
  const [stern, bow, keel] = item.atSea ? [size * SHIP.stern, size * SHIP.bow, size * (SHIP.keel - h / 2)] : [0, 0, 0];
  return {
    size, line: Math.max(1.5, size * 0.05), frameW: size * w, frameH: size * h, imageSize: size * image, bandH: size * 0.74, notch: size * 0.15,
    name: nameOf(item), nameSize: nameHeight(size), tabW, tabH: tabW > 0 ? nameHeight(size) : 0,
    men: menText(item), menSize: textH * 1.35, textH, strengthAt: size * (PAD - tuck) + strengthW / 2,
    rankAt: size * RANK_WIDTH / 2, stern, bow, keel,
    left: size * (w / 2 + (item.rank > 0 ? RANK_WIDTH + TAIL : LEFT_END)) + stern, right: size * (w / 2 - tuck + PAD * 2 + TAIL) + strengthW + bow,
  };
}

const nameOf = ({ number }: CardItem): string => (number === null ? '' : `QĐ${number}`);
const menText = ({ men }: CardItem): string => men?.toLocaleString('vi-VN') ?? '';
const nameHeight = (size: number): number => Math.max(11.5, size * 0.36);
const textHeight = (size: number): number => Math.max(8, size * 0.3);

const scaleOf = (item: CardItem, size: number, widthOf: WidthOf): Pick<CardBox, 'size' | 'tabW' | 'menW' | 'item'> => {
  const name = nameOf(item);
  return {
    size, item, menW: item.men === null ? textHeight(size) * 0.9 : widthOf(menText(item), textHeight(size) * 1.35),
    tabW: name ? widthOf(name, nameHeight(size)) + size * 0.36 : 0,
  };
};

/** A card with the middle of its frame at (cx, cy). */
export function cardBoxAt(item: CardItem, cx: number, cy: number, size: number, widthOf: WidthOf): CardBox {
  const scale = scaleOf(item, size, widthOf);
  const { left, right, frameH, tabH, keel } = cardLayout(scale);
  return { ...scale, corps: item.corps, province: item.province, x: cx - left, y: cy - frameH / 2 - tabH, w: left + right, h: frameH + tabH + keel, cx, cy };
}

interface OnTheWay { road: string; middle: Point; /** How far it has come since the turn began, in units of the map. */ gone: Point }
/** Where corps that are told to go somewhere are shown, by corps. Those on the way between the same two provinces share a `road`. */
function placesOnTheWay(scene: Scene, crossings: Crossings, share: number): Map<number, OnTheWay> {
  return new Map(scene.orders.flatMap((order) => {
    const middle = order.type === 'bombard' ? null : crossings.middleOf(order);
    if (!middle) return [];
    const [x, y] = crossings.placeOn(order, share) ?? middle;
    return [[order.corps, { road: order.path.slice(0, 2).sort((a, b) => a - b).join('/'), middle, gone: [x - middle[0], y - middle[1]] }] as const];
  }));
}

/** Where the cards of places stand: `at` in units of the map, and how far above it, in pixels; null for just above the symbol. */
export interface CardPlaces { at: Anchors; rise: (place: number) => number | null }

/**
 * Finds a place for every card in the window: above the symbol of its province and stacked upwards,
 * or around the middle of its arrow while it has an order to go somewhere. From there it goes on as `share` of the turn goes by.
 */
export function placeCards(scene: Scene, bundle: Bundle, view: View, widthOf: WidthOf, crossings: Crossings, share = 0, { at, rise }: CardPlaces = { at: middlesOf(bundle.map), rise: () => null }): CardBox[] {
  const lod = lodOf(view.k, bundle.map.zoom);
  if (isFar(lod)) return [];
  const boxes: CardBox[] = [];
  const measure = (item: CardItem) => {
    const scale = scaleOf(item, sizeOf(item, view.k, isDetailed(lod)), widthOf);
    const { left, right, frameH, tabH, keel } = cardLayout(scale);
    return { scale, left, right, frameH, keel, h: frameH + tabH + keel };
  };
  const places = placesOnTheWay(scene, crossings, share);
  /** Puts a card with the middle of its frame at `cx`, and returns where the next one above it ends. */
  const put = ({ scale, left, right, frameH, keel, h }: ReturnType<typeof measure>, cx: number, bottom: number): number => {
    const { corps, province } = scale.item;
    // Stacked where they start, so that nobody changes places on the way.
    const [dx, dy] = (places.get(corps ?? -1)?.gone ?? [0, 0]).map((units) => units * view.k) as Point;
    const box = { ...scale, corps, province, x: cx - left + dx, y: bottom - h + dy, w: left + right, h, cx: cx + dx, cy: bottom - keel - frameH / 2 + dy };
    if (box.x <= view.w && box.x + box.w >= 0 && box.y <= view.h && box.y + h >= 0) boxes.push(box);
    return bottom - h - GAP;
  };

  const roads = new Map<string, { middle: Point; items: CardItem[] }>();
  for (const [index, items] of scene.cards) {
    const staying = items.filter((item) => {
      const place = places.get(item.corps ?? -1);
      if (!place) return true;
      const road = roads.get(place.road) ?? { middle: place.middle, items: [] };
      road.items.push(item);
      roads.set(place.road, road);
      return false;
    });
    const place = at(index);
    if (!place) continue;
    const [cx, y] = toScreen(view, ...place);
    const above = rise(index) ?? 0;
    if (cx < -MARGIN || y < -MARGIN || cx > view.w + MARGIN || y - above > view.h + 2 * MARGIN) continue;
    let bottom = y - (rise(index) ?? (scene.raised.has(index) ? symbolRadius(view.k) * 1.1 : 2)) - GAP;
    for (const item of staying) if (!item.far || isDetailed(lod)) bottom = put(measure(item), cx, bottom);
  }
  // Last, so that they lie on top of those that stay.
  for (const { middle, items } of roads.values()) {
    const cards = items.map(measure);
    const [x, y] = toScreen(view, ...middle);
    let bottom = y + (cards.reduce((sum, { h }) => sum + h + GAP, 0) - GAP) / 2;
    for (const card of cards) bottom = put(card, x + (card.left - card.right) / 2, bottom);
  }
  return boxes;
}

/** The size of a card at a zoom; `isNear`: at the near level and the close one. */
export function sizeOf({ men, relation }: Pick<CardItem, 'men' | 'relation'>, k: number, isNear: boolean): number {
  if (men === null) return isNear ? 32 : 22;
  if (isNear) return 40;
  return k < SMALL_BELOW || relation === 'other' ? 24 : 27;
}

/** A box between two corners, whichever of them comes first. */
export const boxBetween = (ax: number, ay: number, bx: number, by: number): Box => [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];

/** The player's own corps whose cards touch the box. */
export function corpsInBox(boxes: readonly CardBox[], [ax, ay, bx, by]: Box): number[] {
  const [x0, y0, x1, y1] = boxBetween(ax, ay, bx, by);
  return boxes.flatMap(({ corps, item, x, y, w, h }) =>
    (corps !== null && item.relation === 'self' && x <= x1 && x + w >= x0 && y <= y1 && y + h >= y0 ? [corps] : []));
}

/** The card under a point. Where two almost touch, the one drawn last wins. */
export function cardAt(boxes: readonly CardBox[], x: number, y: number): CardBox | null {
  return boxes.findLast((box) => x > box.x - REACH && x < box.x + box.w + REACH && y > box.y - REACH && y < box.y + box.h + REACH) ?? null;
}
