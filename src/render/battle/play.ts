import type { Relation } from '../../core/diplomacy.ts';
import type { Bundle, Point } from '../../core/packs/types.ts';
import { isDetailed, isFar, lodOf, toScreen, toWorld, type View } from '../../core/view.ts';
import { anchorsAt } from '../anchors.ts';
import { cardBoxAt, sizeOf, type CardBox, type WidthOf } from '../cards.ts';
import type { Fight, Party } from '../fights.ts';
import { colorOf } from '../scene.ts';
import type { TownSpot } from '../town/spot.ts';
import { ground, rising } from './effects.ts';
import { battleKind, type BattlePictures } from './pictures.ts';
import { drawEngines, siegeBefore, siegeBehind, type Assault } from './siege.ts';
import { actorsAt, directionOf, DRAFT_SIZE, enginePosts, isCardNow, isCardOf, isOnStage, spotsAt, type Actor, type Area, type PartyPlaces, type Stand } from './staging.ts';
import { battleStart, SETTLE, smokeTime, watchTime } from './timing.ts';
import { battle, type Army } from './troops.ts';

type Context = CanvasRenderingContext2D;

/** What is written over a battle. */
export interface BattleWords { lost: (men: number) => string; wall: (damage: number) => string; breach: string }

interface Camp extends Area { cx: number }
interface Running {
  fight: Fight;
  begun: number;
  /** Where the cards and the engines were in the last frame before, in units of the map. */
  starts: PartyPlaces;
  engines: Point | null;
  /** The next turn has begun: its cards are back on the map, only smoke is left. */
  isOver: boolean;
}

/** Cards stand this much above the middle of their province, in pixels of the draft. */
const LIFT = 36;
const UNKNOWN_FALLS = 0.35;
const COLORS = { own: '#ff8b7a', other: '#fff', wall: '#ffd873' };
/** Room around a card that is drawn on a sheet of its own, for its rim. */
const RIM = 12;

/** The fights of a turn that are really shown, and for how many ms there is something to watch. */
export interface Watched { length: number; fights: readonly Fight[] }
export const NOTHING_WATCHED: Watched = { length: 0, fights: [] };

/** Plays the fights of a turn on the map. */
export class BattlePlay {
  private readonly bundle: Bundle;
  private readonly pictures: BattlePictures;
  private readonly words: BattleWords;
  private readonly hasGuns: boolean;
  private readonly spotOf: (province: number) => TownSpot;
  private readonly sheet = document.createElement('canvas');
  private running: Running[] = [];

  constructor(bundle: Bundle, pictures: BattlePictures, words: BattleWords, spotOf: (province: number) => TownSpot) {
    this.bundle = bundle;
    this.spotOf = spotOf;
    this.pictures = pictures;
    this.words = words;
    this.hasGuns = battleKind(bundle) === 'guns';
  }

  get isPlaying(): boolean { return this.running.length > 0; }

  /** Starts the fights that are in the window, and ends those of the turn before, whose cards go home. `boxes` are the cards of the last frame. */
  begin(fights: readonly Fight[], view: View, boxes: readonly CardBox[], now: number): Watched {
    for (const one of this.running) one.isOver = true;
    if (isFar(lodOf(view.k, this.bundle.map.zoom))) return NOTHING_WATCHED;
    const seen = fights.filter(({ place }) => {
      const at = this.placeOf(view, place);
      return at !== null && at[0] >= 0 && at[1] >= 0 && at[0] <= view.w && at[1] <= view.h;
    });
    /** A card outside the window is not in `boxes`, but its place is known. */
    const onMap = (box: CardBox | undefined, place: number | null): Point | null => {
      if (box) return toWorld(view, box.cx, box.cy);
      const known = place === null ? null : this.placeOf(view, place);
      return known && toWorld(view, known[0], known[1] - LIFT);
    };
    this.running.push(...seen.map((fight): Running => ({
      fight, begun: now, isOver: false, engines: onMap(this.findEngines(fight, boxes), fight.siege?.engines ?? null),
      starts: { attacker: onMap(fight.attacker ? this.findCard(fight.attacker, fight, boxes, true, isCardOf) : undefined, fight.attacker?.from ?? null), defender: onMap(this.findCard(fight.defender, fight, boxes, true, isCardOf), fight.defender.from ?? fight.place) },
    })));
    return { length: Math.max(0, ...seen.map(watchTime)), fights: seen };
  }

  /** Forgets what is over. */
  update(now: number): void {
    this.running = this.running.filter(({ fight, begun }) => now - begun < smokeTime(fight));
  }

  /** Whether a scene draws this card of the map itself. */
  takes(box: CardBox, now: number): boolean {
    return this.running.some(({ fight, begun, isOver }) => !isOver && isOnStage(fight, box, now - begun));
  }

  /** Whether the outcome of a fight in this place is still open to the player. */
  isOpen(place: number, now: number): boolean {
    return this.running.some(({ fight, begun, isOver }) => !isOver && fight.place === place && now - begun < watchTime(fight) + SETTLE);
  }

  /** What lies under all cards of the map. */
  drawGround(context: Context, view: View, now: number): void {
    const scale = this.scaleAt(view);
    for (const { fight, begun } of this.running) {
      const at = this.placeOf(view, fight.place);
      if (!at) continue;
      context.save();
      context.translate(...at);
      context.scale(scale, scale);
      ground(context, [0, fight.siege ? -8 : 6 - LIFT], now - begun);
      context.restore();
    }
  }

  /** `boxes`: all cards of the map as they are now. */
  draw(context: Context, view: View, now: number, dpr: number, boxes: readonly CardBox[], widthOf: WidthOf, drawBox: (target: Context, box: CardBox) => void): void {
    for (const one of this.running) {
      const at = this.placeOf(view, one.fight.place);
      if (at) this.drawScene(context, one, now - one.begun, { view, at, dpr, boxes, drawBox, stand: this.standAt(at, view, widthOf) });
    }
    context.globalAlpha = 1;
  }

  private scaleAt({ k }: View): number {
    return sizeOf({ men: 1, relation: 'self' }, k, isDetailed(lodOf(k, this.bundle.map.zoom))) / DRAFT_SIZE;
  }

  private standAt([x, y]: Point, view: View, widthOf: WidthOf): Stand {
    const { k } = view;
    const isNear = isDetailed(lodOf(k, this.bundle.map.zoom));
    const scale = this.scaleAt(view);
    return { middle: [x, y - LIFT * scale], scale, hasGuns: this.hasGuns, boxOf: (item, cx, cy) => cardBoxAt(item, cx, cy, sizeOf(item, k, isNear), widthOf) };
  }

  private drawScene(context: Context, { fight, starts, engines, isOver }: Running, t: number, { view, at, dpr, boxes, drawBox, stand }: {
    view: View; at: Point; dpr: number; boxes: readonly CardBox[]; drawBox: (target: Context, box: CardBox) => void; stand: Stand;
  }): void {
    const { pictures, words, hasGuns } = this;
    const { scale } = stand;
    const { siege, attacker, defender, attackerWon, atSea } = fight;
    const onScreen = (point: Point | null): Point | null => point && toScreen(view, ...point);
    const from: PartyPlaces = { attacker: onScreen(attacker ? starts.attacker : engines), defender: onScreen(starts.defender) };
    const home = this.homes(fight, boxes);
    const dir = directionOf(stand, from);
    const start = battleStart(fight);

    /** Draws in pixels of the draft around the middle of the province. */
    const inDraft = (draw: () => void) => {
      context.save();
      context.translate(...at);
      context.scale(scale, scale);
      draw();
      context.restore();
    };
    const colorsOf = (relation: Relation) => colorOf(this.bundle.style, relation);
    const besieged: Assault | null = siege && this.assaultOf(fight, engines && this.campOf(fight, boxes, onScreen(engines) ?? at), at, scale, colorsOf(siege.by), colorsOf(defender.relation));
    if (besieged) inDraft(() => siegeBehind(context, pictures, besieged, t));
    if (!isOver && t < watchTime(fight) + SETTLE) for (const actor of actorsAt(fight, t, stand, from, home)) this.drawActor(context, actor, stand, dpr, drawBox);
    inDraft(() => {
      if (besieged) drawEngines(context, pictures, besieged, t);
      if (attacker) {
        const sides = [this.armyOf(attacker, dir > 0 ? -1 : 1, !attackerWon), this.armyOf(defender, dir, attackerWon)] as const;
        const [left, right] = dir > 0 ? sides : [sides[1], sides[0]];
        battle(context, pictures, [0, siege ? -2 : 6 - LIFT], t - start, { left, right, hasGuns, atSea });
      }
      if (besieged) siegeBefore(context, pictures, besieged, t);
    });
    if (isOver) return;

    inDraft(() => {
      if (siege && siege.hurt > 0) rising(context, words.wall(siege.hurt), [0, -LIFT - 28], t, { from: 440, to: siege.breaks ? 1120 : 1500 }, COLORS.wall);
      if (siege?.breaks) rising(context, words.breach, [0, -LIFT - 34], t, { from: 1090, to: 2200 }, COLORS.own, 27);
      if (!attacker) return;
      for (const { party: { lost, relation }, at: [x, y] } of spotsAt(fight, t, stand, from, home)) {
        if (lost) rising(context, words.lost(lost), [(x - at[0]) / scale, (y - at[1]) / scale - 36], t, { from: start + 900, to: start + 1950 }, relation === 'self' || relation === 'ally' ? COLORS.own : COLORS.other);
      }
    });
  }

  private assaultOf({ siege }: Fight, camp: Camp | null, at: Point, scale: number, attacker: string, defender: string): Assault {
    const dir = camp && camp.cx <= at[0] ? 1 : -1;
    const card = camp && { x: (camp.x - at[0]) / scale, y: (camp.y - at[1]) / scale, w: camp.w / scale, h: camp.h / scale };
    return { foot: [0, -12], engines: card ? enginePosts(card, dir, siege?.storms ?? false) : [], dir, attacker, defender, breaks: siege?.breaks ?? false, hasGuns: this.hasGuns };
  }

  /** The card of the corps with the engines, or only its place when it is not in the window. */
  private campOf(fight: Fight, boxes: readonly CardBox[], [x, y]: Point): Camp {
    return this.findEngines(fight, boxes) ?? boxes.find(({ province }) => province === fight.siege?.engines) ?? { cx: x, x, y, w: 0, h: 0 };
  }

  private findEngines({ siege }: Fight, boxes: readonly CardBox[]): CardBox | undefined {
    return siege ? boxes.find(({ province, item }) => province === siege.engines && item.relation === siege.by) : undefined;
  }

  private armyOf({ relation, rides, lost, card }: Party, side: -1 | 1, flees: boolean): Army {
    const falls = lost !== null && card?.men ? 0.2 + lost / card.men : UNKNOWN_FALLS;
    return { color: colorOf(this.bundle.style, relation), rides, falls, side, flees };
  }

  /** Where the turn has put the cards. Whoever was beaten may be out of sight or gone. */
  private homes(fight: Fight, boxes: readonly CardBox[]): PartyPlaces {
    const at = (party: Party | null, hasLeft: boolean): Point | null => {
      const box = party && this.findCard(party, fight, boxes, hasLeft, isCardNow);
      return box ? [box.cx, box.cy] : null;
    };
    return { attacker: at(fight.attacker, !fight.attackerWon), defender: at(fight.defender, false) };
  }

  /** The card of a side. That of others stands where they came from as well: `hasLeft`: they are not in the province itself. */
  private findCard(party: Party, { place }: Fight, boxes: readonly CardBox[], hasLeft: boolean, isTheirs: typeof isCardOf): CardBox | undefined {
    const found = boxes.filter((box) => isTheirs(party, place, box));
    const own = found.find(({ corps }) => corps !== null);
    if (own) return own;
    const wanted = party.from !== null && hasLeft ? party.from : place;
    return found.find(({ province }) => province === wanted);
  }

  private drawActor(context: Context, { item, cx, cy, alpha }: Actor, stand: Stand, dpr: number, drawBox: (target: Context, box: CardBox) => void): void {
    if (alpha <= 0) return;
    const box = stand.boxOf(item, cx, cy);
    if (alpha >= 1) return drawBox(context, box);
    // Cards set the transparency of their parts themselves, so one that fades is drawn on a sheet of its own.
    const [x, y, w, h] = [box.x - RIM, box.y - RIM, box.w + RIM * 2, box.h + RIM * 2];
    this.sheet.width = Math.ceil(w * dpr);
    this.sheet.height = Math.ceil(h * dpr);
    const target = this.sheet.getContext('2d');
    if (!target) return;
    target.setTransform(dpr, 0, 0, dpr, -x * dpr, -y * dpr);
    drawBox(target, box);
    context.save();
    context.globalAlpha = alpha;
    context.drawImage(this.sheet, x, y, this.sheet.width / dpr, this.sheet.height / dpr);
    context.restore();
  }

  private placeOf(view: View, place: number): Point | null {
    const found = anchorsAt(this.bundle, lodOf(view.k, this.bundle.map.zoom), this.spotOf)(place);
    return found && toScreen(view, ...found);
  }
}
