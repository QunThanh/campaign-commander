import type { Point } from '../../core/packs/types.ts';
import type { CardBox } from '../cards.ts';
import type { Fight, Party } from '../fights.ts';
import type { CardItem } from '../scene.ts';
import { BATTLE, battleStart, isStorm, part, SETTLE, SIEGE, slowly, watchTime } from './timing.ts';

/** The size of cards for which the scene was drawn, in CSS pixels. */
export const DRAFT_SIZE = 27;
/** Room between the cards and the middle of the fight, in pixels of the draft. */
const GAP = { battle: 60, siege: 70, guns: 26 };
const AWAY = 46;
/** How far a side without a card reaches. */
const NO_CARD = 24;

/** Where the cards of both sides are on the screen; null for one that is not there. While only engines fire, theirs counts as the attacker's. */
export interface PartyPlaces { attacker: Point | null; defender: Point | null }
/** What the scene stands on. */
export interface Stand {
  /** What they fight for, on the screen. */
  middle: Point;
  /** Size of the cards beside that of the draft. */
  scale: number;
  hasGuns: boolean;
  boxOf: (item: CardItem, cx: number, cy: number) => CardBox;
}
export interface Actor { item: CardItem; cx: number; cy: number; alpha: number; lost: number | null }
/** A side on the stage, with or without a card. */
export interface Spot { party: Party; at: Point; alpha: number }

const mixed = (a: Point, b: Point, share: number): Point => [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];

/** 1 when the attacker stands on the left and goes to the right. Whoever comes from out of sight stands on the right. */
export const directionOf = ({ middle }: Stand, { attacker }: PartyPlaces): 1 | -1 => (attacker && attacker[0] <= middle[0] ? 1 : -1);

/** Where both sides are `t` ms after the turn. `starts`: where the cards were in the last frame before; `home`: where they are now, null when they are gone. */
export function spotsAt(fight: Fight, t: number, stand: Stand, starts: PartyPlaces, home: PartyPlaces): Spot[] {
  const { middle, scale, hasGuns, boxOf } = stand;
  const dir = directionOf(stand, starts);
  const end = watchTime(fight);
  const after = slowly(part(t, end, end + SETTLE));
  const gap = ((fight.siege ? GAP.siege : GAP.battle) + (hasGuns ? GAP.guns : 0)) * scale;

  const spotOf = (party: Party, side: 1 | -1, start: Point | null, last: Point | null, [from, to]: readonly [number, number]): Spot => {
    const box = party.card && boxOf(party.card, 0, 0);
    const reach = box ? (side < 0 ? box.x + box.w : -box.x) : NO_CARD * scale;
    const post: Point = [middle[0] + side * (reach + gap), middle[1]];
    let at = mixed(start ?? [post[0] + side * AWAY * scale, post[1]], post, slowly(part(t, from, to)));
    if (!fight.siege) for (const [i, blow] of BATTLE.blows.entries()) {
      const since = t - blow;
      if (since < 0) continue;
      // Thrown back and in again; after the last blow they only settle.
      const back = Math.sin(part(since, 0, 300) * Math.PI) * (i === 0 ? 7 : 2);
      const shake = Math.sin(since / 14) * Math.exp(-since / 90) * 3;
      at = [at[0] + side * back * scale, at[1] - side * dir * shake * scale];
    }
    return { party, at: mixed(at, last ?? [at[0] + side * AWAY * scale, at[1]], after), alpha: (start ? 1 : part(t, from, to)) * (last ? 1 : 1 - after) };
  };
  const runs = [0, fight.siege ? 280 : 260] as const;
  const storms = [SIEGE.storm - 200, SIEGE.storm + 250] as const;
  const defender = spotOf(fight.defender, dir, starts.defender, home.defender, runs);
  if (!fight.attacker) return [defender];
  return [spotOf(fight.attacker, dir > 0 ? -1 : 1, starts.attacker, home.attacker, isStorm(fight) ? storms : runs), defender];
}

/** What an engine covers around its feet. */
const ENGINE = { side: 26, up: 48, down: 8 };
/** How close they come to the wall. */
const CLOSEST = 92;
/** So low that the card of those who storm stands above them. */
const STORM_LEVEL = 32;

/** What a card takes up. */
export interface Area { x: number; y: number; w: number; h: number }

/** Where two engines stand, in pixels of the draft around the middle of the besieged place: before the card of their corps, or above and below it where there is no room. */
export function enginePosts(card: Area, dir: 1 | -1, storms: boolean): Point[] {
  const [top, bottom] = [card.y, card.y + card.h];
  /** From the wall to the near side of the card. */
  const near = dir > 0 ? -card.x - card.w : card.x;
  const before = near - ENGINE.side;
  const hasRoom = before - 10 >= CLOSEST;
  const middle = (top + bottom) / 2;
  const close = Math.max(CLOSEST, near + ENGINE.side);
  const posts: Point[] = hasRoom ? [[before - 10, middle - 8], [before, middle + 32]] : [[close, top - ENGINE.down], [close + 10, bottom + ENGINE.up]];
  const low = Math.max(STORM_LEVEL, hasRoom ? middle - 8 : bottom + ENGINE.up);
  const placed = storms ? posts.map(([x], i): Point => [x, low + i * 36]) : posts;
  return placed.map(([x, y]) => [-dir * x, y]);
}

/** The cards of a scene at a moment, without drawing anything. */
export function actorsAt(fight: Fight, t: number, stand: Stand, starts: PartyPlaces, home: PartyPlaces): Actor[] {
  const begin = battleStart(fight);
  const fallen = part(t, begin + 500, begin + 1650);
  return spotsAt(fight, t, stand, starts, home).flatMap(({ party: { card, lost }, at: [cx, cy], alpha }) => {
    if (!card) return [];
    const men = card.men === null ? null : Math.max(0, card.men - Math.round((lost ?? 0) * fallen));
    return [{ item: { ...card, men }, cx, cy, alpha, lost }];
  });
}

/** Whether a card of the map as it was before the turn stands for this side: one of its corps, or what the player sees of the others. */
export const isCardOf = ({ relation, corps, card, from }: Party, place: number, box: CardBox): boolean => {
  if (box.corps !== null) return corps.includes(box.corps);
  return corps.length === 0 && card !== null && box.item.relation === relation && (box.province === place || box.province === from);
};

/** The same for the map after the turn. */
export const isCardNow = ({ now, card, from }: Party, place: number, box: CardBox): boolean => {
  if (box.corps !== null) return now.corps.includes(box.corps);
  return card !== null && now.relations.includes(box.item.relation) && (box.province === place || box.province === from);
};

/** Cards of the map that a running scene draws itself. */
export function isOnStage(fight: Fight, box: CardBox, t: number): boolean {
  if (t >= watchTime(fight) + SETTLE) return false;
  return [fight.attacker, fight.defender].some((party) => party !== null && isCardNow(party, fight.place, box));
}
