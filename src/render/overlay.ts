import type { Game } from '../core/game.ts';
import type { BattlePlay, Watched } from './battle/play.ts';
import type { Fight } from './fights.ts';
import type { Box, Point } from '../core/packs/types.ts';
import { placeAt } from '../core/places.ts';
import { holderOf } from '../core/state.ts';
import { boxOf, isDetailed, isFar, levelWeights, lodOf, toScreen, type Lod, type View } from '../core/view.ts';
import { FONT, placeCards, symbolRadius, type CardBox, type WidthOf } from './cards.ts';
import { anchorsAt } from './anchors.ts';
import { mix, ringOn, RINGS } from './colors.ts';
import { Crossings } from './crossings.ts';
import { dotsOf, drawDots } from './dots.ts';
import { drawCard } from './drawCard.ts';
import { countryNames, provinceNames, type Spot } from './farNames.ts';
import { placeLabels, type LabelItem, type Taken } from './labels.ts';
import { GROUND, groundShare, TINT, type Marks } from './mapLayer.ts';
import { drawMarks, drawOrders, drawWallBar, EdgeLayer } from './orders.ts';
import { colorOf, sceneOf, type Scene } from './scene.ts';
import type { SymbolKind, SymbolSet } from './symbols.ts';
import { drawTown } from './town/draw.ts';
import { drawHills, hillPaths } from './town/hills.ts';
import { modern } from './town/looks/modern.ts';
import { old } from './town/looks/old.ts';
import { townLook, type TownPictures } from './town/pictures.ts';
import type { TownPlanner } from './town/planner.ts';
import { warmUp } from './town/veil.ts';

const SEA_TEXT = '#3a86ab';
const MUTED_TEXT = '#4a4740';
const ALL_NAMES_ZOOM = 2.6;
const UNOWNED_NAMES_ZOOM = 1.1;
const MAX_WIDTHS = 20_000;
const MARGIN = 120; // CSS pixels around the window that still count as visible

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const CHOSEN_LINE = 3.5; // CSS pixels
const MARK_SIZES = [15, 32] as const; // smallest and largest, CSS pixels
const ZONE_LINE = { width: 1.4, dash: [7, 6] }; // CSS pixels
const FAINT_RIVERS = 0.45; // how strong rivers are on the far levels
const NAME_EDGE = '#fffdf4';
const HILLS = { mid: 0.42, close: 0.8 }; // how strong mountains are
const CLOSE_RIVER = '#7c9fac';
const CLOSE_BORDER = { color: '#3b3932', strength: 0.55 };
const WALL = 100; // lengths from the middle of a town
const TOWN_REACH = 800; // lengths around it in which something may be drawn
const NAME_BELOW = 1.52; // radii of the wall below the middle of a town
const CARDS_ABOVE = 1.42;
const BESIDE_CARD = 62; // CSS pixels from the middle of a card to what stands beside it
const PLAN_AHEAD = 0.85; // share of the zoom of the close level from which towns are worked out

/** What the last frame has shown of a town, for tests. */
export interface ShownTown { isReady: boolean; isHidden: boolean; drawn: string[] }

/** Everything drawn above the map with the 2D canvas: rivers, mountains, symbols and names. */
export class Overlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly game: Game;
  private readonly symbols: SymbolSet;
  private readonly battles: BattlePlay;
  private readonly edges: EdgeLayer;
  private readonly crossings: Crossings;
  /** The same ways from town to town. */
  private readonly closeCrossings: Crossings;
  private readonly planner: TownPlanner;
  private readonly pictures: TownPictures;
  private readonly hills: Path2D[] | null;
  private towns = new Map<number, ShownTown>();
  private readonly rivers: { path: Path2D; width: number }[];
  /** Borders between sea zones. */
  private readonly zoneLines = new Path2D();
  private capitalOf = new Map<number, number>();
  private scene: Scene | null = null;
  private hasTravellers = false;
  private lod: Lod = 'countries';
  /** Names of the far levels, kept until the view or the state changes. */
  private readonly farNames = new Map<string, { view: View; revision: number; spots: Spot[] }>();
  private sceneAt = -1;
  private boxes: CardBox[] = [];
  /** With the cards that a scene draws itself. */
  private placed: CardBox[] = [];
  private readonly showAt: Map<string, 'mid' | 'near'>;
  private readonly widths = new Map<string, number>();
  private readonly outlines = new Map<number, Path2D>();
  /** The boxes around provinces. */
  private readonly landBoxes = new Map<number, Box | null>();
  private dpr = 1;

  constructor(canvas: HTMLCanvasElement, game: Game, symbols: SymbolSet, battles: BattlePlay, planner: TownPlanner, pictures: TownPictures) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Không tạo được lớp vẽ nhãn.');
    const { map, units } = game.bundle;
    this.canvas = canvas;
    this.context = context;
    this.game = game;
    this.symbols = symbols;
    this.battles = battles;
    this.edges = new EdgeLayer(game.bundle);
    this.crossings = new Crossings(map);
    this.planner = planner;
    this.pictures = pictures;
    this.closeCrossings = new Crossings(map, anchorsAt(game.bundle, 'close', (province) => planner.spotOf(province)));
    this.hills = game.bundle.hills && hillPaths(game.bundle.hills);
    this.showAt = new Map(units.buildings.map((building) => [building.id, building.showAt]));
    for (const { border } of map.seaLinks) border.forEach(([x, y], i) => (i === 0 ? this.zoneLines.moveTo(x, y) : this.zoneLines.lineTo(x, y)));
    this.rivers = map.rivers.map(({ lines, width }) => {
      const path = new Path2D();
      for (const line of lines) line.forEach(([x, y], i) => (i === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
      return { path, width };
    });
    // While nobody waits for a frame: later it would make the first town jerk.
    if (map.zoom.close === undefined) return;
    requestIdleCallback(warmUp);
    const prepare = (deadline: IdleDeadline) => { if (planner.prepare(() => deadline.timeRemaining() > 2)) requestIdleCallback(prepare); };
    requestIdleCallback(prepare);
  }

  /** Text widths measured before the fonts arrived are wrong. */
  fontsChanged(): void {
    this.widths.clear();
    this.farNames.clear();
  }

  /** Cards of the last frame, in the order they were drawn. */
  get cards(): readonly CardBox[] {
    return this.boxes;
  }

  /** What the last frame has shown of the town of a province. */
  townOf(province: number): ShownTown | null {
    return this.towns.get(province) ?? null;
  }

  /** Whether any card moves with the days, so that nothing is painted for nothing. */
  get isMoving(): boolean {
    return this.hasTravellers && !isFar(this.lod);
  }

  /** Plays the fights of the last turn that are in the window, from where the last frame has shown the cards. */
  begin(fights: readonly Fight[], view: View, now: number): Watched {
    return this.battles.begin(fights, view, this.placed, now);
  }

  /** Whether the next frame will look different although nothing has changed. */
  get isPlaying(): boolean {
    return this.battles.isPlaying;
  }

  /** `tints`: colours of the provinces that go before those of their owners. `share`: how much of the turn has gone by. `now`: ms, for the scenes. */
  draw(view: View, marks: Marks, tints: readonly string[] | null, selected: ReadonlySet<number>, dpr: number, share = 0, now = 0): void {
    this.dpr = dpr;
    const { canvas, context, game } = this;
    const width = Math.round(view.w * dpr);
    const height = Math.round(view.h * dpr);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, view.w, view.h);

    const { map, style } = game.bundle;
    const lod = lodOf(view.k, map.zoom);
    this.lod = lod;
    const weights = levelWeights(view.k, map.zoom);
    const scene = this.currentScene();
    const isHere = weights.mid + weights.close;
    const seen = view.k < (map.zoom.close ?? Infinity) * PLAN_AHEAD ? [] : this.seenProvinces(view);
    // The stripes of an occupier only the map has, and only when it shows countries.
    this.withAlpha(weights.close, () => this.drawGround(view, dpr, (province) => this.colorOfLand(province, marks, tints, 1), tints ? seen : seen.filter((province) => !game.state.occupier[province])));
    this.withAlpha(isHere, () => this.drawMountains(view, dpr, weights));
    this.withAlpha(FAINT_RIVERS + isHere * (1 - FAINT_RIVERS), () => this.drawRivers(view, dpr, lod));
    this.withAlpha(isHere, () => {
      this.drawZoneLines(view, dpr);
      // A moat lies around the town itself close by.
      this.edges.draw(context, view, dpr, lod === 'close' ? scene.edges.flatMap((edge) => (edge.defended ? [{ ...edge, moat: false }] : [])) : scene.edges);
    });
    this.withAlpha(weights.close * CLOSE_BORDER.strength, () => this.drawBorders(view, dpr, seen));
    const ringAt = (place: number) => (map.provinces[place] ? ringOn(this.colorOfLand(place, marks, tints, weights.close)) : RINGS[0]);
    this.drawChosen(view, dpr, marks, ringAt);
    this.drawTowns(view, scene, weights.close, seen);
    const fights = scene.fights.filter((place) => !this.battles.isOpen(place, now));
    const widthOf = (text: string, size: number) => this.widthOf(text, size, 700);
    const isClose = lod === 'close';
    const crossings = isClose ? this.closeCrossings : this.crossings;
    const at = anchorsAt(game.bundle, lod, (province) => this.planner.spotOf(province));
    const rise = (place: number) => (isClose && map.provinces[place] ? this.radiusOf(place, view) * CARDS_ABOVE : null);
    if (!isFar(lod)) drawOrders(context, view, scene, crossings, style);
    this.placed = placeCards(scene, game.bundle, view, widthOf, crossings, share, { at, rise });
    this.battles.update(now);
    // What a scene moves around is neither drawn twice nor clicked.
    this.boxes = this.placed.filter((box) => !this.battles.takes(box, now));
    this.withAlpha(weights.mid, () => this.drawPlaces(view, lod, { ...scene, fights }));
    this.withAlpha(weights.close, () => this.drawNames(view, { ...scene, fights }, seen));
    for (const level of ['provinces', 'countries'] as const) this.withAlpha(weights[level], () => this.drawFar(view, level, { ...scene, fights }, widthOf));
    if (isFar(lod)) return;
    const look = { symbols: this.symbols, style, dpr };
    this.battles.drawGround(context, view, now);
    for (const box of this.boxes) drawCard(context, box, box.corps !== null && selected.has(box.corps) ? ringAt(box.province) : null, look);
    this.battles.draw(context, view, now, dpr, this.placed, widthOf, (target, box) => drawCard(target, box, null, look));
  }

  /** Draws nothing at all where nothing would be seen. */
  private withAlpha(alpha: number, draw: () => void): void {
    if (alpha <= 0) return;
    this.context.save();
    this.context.globalAlpha = alpha;
    draw();
    this.context.restore();
  }

  /** Symbols, signs and names of provinces, and of the lands around them. */
  private drawPlaces(view: View, lod: Lod, scene: Scene): void {
    const { context, game: { bundle: { map, style } } } = this;
    const labels = this.geographyLabels(view);
    const signs: Taken[] = [];
    map.provinces.forEach((province, i) => {
      const [x, y] = toScreen(view, province.x, province.y);
      if (x < -MARGIN || y < -MARGIN || x > view.w + MARGIN || y > view.h + MARGIN) return;
      this.drawProvince(i, x, y, view.k, lod, labels, signs, scene);
    });
    if (isDetailed(lod)) labels.push(...this.zoneLabels(view));
    const middle = (place: number): Point | null => {
      const found = placeAt(map, place);
      return found ? toScreen(view, found.x, found.y) : null;
    };
    const marks = drawMarks(context, view, scene, middle, symbolRadius(view.k), style);
    const taken = [...marks, ...signs, ...this.boxes.map(({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2, w, h: h + 4 }))];
    for (const label of placeLabels(labels, taken)) this.drawText(label);
  }

  // ---------- Close by ----------
  /** Provinces with a part in the window, the one next to its middle first. */
  private seenProvinces(view: View): number[] {
    const { map, outlines } = this.game.bundle;
    const [right, bottom] = [view.x + view.w / view.k, view.y + view.h / view.k];
    const away = (province: number) => { const { x, y } = this.planner.spotOf(province); return Math.hypot(x - (view.x + right) / 2, y - (view.y + bottom) / 2); };
    return map.provinces.flatMap(({ id }, i) => {
      const box = this.landBoxes.get(i) ?? boxOf((outlines[id] ?? []).flat());
      this.landBoxes.set(i, box);
      return box && box[0] < right && box[2] > view.x && box[1] < bottom && box[3] > view.y ? [{ i, away: away(i) }] : [];
    }).sort((a, b) => a.away - b.away).map(({ i }) => i);
  }

  /** How far the wall of a town lies from its middle, in pixels. */
  private radiusOf(province: number, view: View): number {
    return this.planner.spotOf(province).scale * view.k * WALL;
  }

  private inMap(view: View, dpr: number, draw: () => void): void {
    const { context } = this;
    context.save();
    context.setTransform(view.k * dpr, 0, 0, view.k * dpr, -view.x * view.k * dpr, -view.y * view.k * dpr);
    draw();
    context.restore();
  }

  /** The colour the map gives a province. `close`: how near the view is to the close level, from 0 to 1. */
  private colorOfLand(province: number, { targets, tone, country }: Marks, tints: readonly string[] | null, close: number): string {
    const { state, bundle: { style } } = this.game;
    const owner = state.owner[province] ?? 0;
    const land = mix(tints?.[province] ?? state.factions[owner - 1]?.color ?? style.unowned, GROUND.color, groundShare(close, tints !== null));
    const shown = targets.has(province) ? mix(land, tone === 'attack' ? style.enemyColor : style.clothColor, TINT.target) : land;
    return !tints && owner > 0 && country === owner - 1 ? mix(shown, '#ffffff', TINT.country) : shown;
  }

  /** The colours of the map once more with smooth borders, as its codes are too coarse here. */
  private drawGround(view: View, dpr: number, groundOf: (province: number) => string, provinces: readonly number[]): void {
    const { context } = this;
    this.inMap(view, dpr, () => {
      for (const province of provinces) {
        context.fillStyle = groundOf(province);
        context.fill(this.outlineOf(province));
      }
    });
  }

  private drawBorders(view: View, dpr: number, seen: readonly number[]): void {
    const { context } = this;
    this.inMap(view, dpr, () => {
      context.lineJoin = 'round';
      context.strokeStyle = CLOSE_BORDER.color;
      context.lineWidth = Math.min(1 + view.k * 0.08, 2) / view.k;
      for (const province of seen) context.stroke(this.outlineOf(province));
    });
  }

  private drawTowns(view: View, scene: Scene, share: number, seen: readonly number[]): void {
    const { context, game: { bundle }, planner } = this;
    this.towns = new Map();
    if (seen.length === 0) return;
    planner.beginFrame();
    const { farm } = bundle.balance.buildings;
    const look = { old, modern }[townLook(bundle)];
    for (const province of seen) {
      const item = scene.townOf(province);
      const spot = planner.spotOf(province);
      const [x, y] = toScreen(view, spot.x, spot.y);
      const scale = spot.scale * view.k;
      const reach = scale * TOWN_REACH;
      if (x < -reach || y < -reach || x > view.w + reach || y > view.h + reach) continue;
      const plan = planner.planOf(province, farm !== null && (item.buildings.includes(farm) || item.work === farm));
      const shown: ShownTown = { isReady: plan !== null, isHidden: item.isHidden, drawn: [] };
      this.towns.set(province, shown);
      if (!plan || share <= 0) continue;
      this.withAlpha(share, () => {
        context.translate(x, y);
        context.scale(scale, scale);
        shown.drawn = drawTown(context, { item, plan, most: scene.mostPeople, harbour: planner.harbourOf(province), scale }, look, this.pictures, bundle);
      });
    }
  }

  /** Names of provinces below their towns, with signs of what goes on, and of the sea. */
  private drawNames(view: View, scene: Scene, seen: readonly number[]): void {
    const { context, game: { bundle: { map, style } } } = this;
    const taken: Taken[] = this.boxes.map(({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2, w, h }));
    for (const province of seen) {
      const spot = this.planner.spotOf(province);
      const [x, middle] = toScreen(view, spot.x, spot.y);
      const radius = this.radiusOf(province, view);
      const [y, size, text] = [middle + radius * NAME_BELOW, clamp(radius * 0.14, 16, 26), map.provinces[province]?.name ?? ''];
      this.drawSpot({ text, lines: [text], x, y, size });
      const w = this.widthOf(text, size, 700);
      taken.push({ x, y, w, h: size }, { x, y: middle, w: radius * 2, h: radius * 2 });
      if (!scene.riots.has(province)) continue;
      const cloth = colorOf(style, scene.relations[holderOf(this.game.state, province) - 1] ?? 'other');
      this.drawImage('marks', 'riot', x + w / 2 + size, y, size * 1.5, cloth);
    }
    // Beside the lowest card of a town.
    const beside = (place: number): Point | null => {
      const spot = map.provinces[place] ? this.planner.spotOf(place) : map.seas[place - map.provinces.length];
      if (!spot) return null;
      const [x, y] = toScreen(view, spot.x, spot.y);
      return map.provinces[place] ? [x, y - this.radiusOf(place, view) * CARDS_ABOVE - 20] : [x, y];
    };
    taken.push(...drawMarks(context, view, scene, beside, BESIDE_CARD, style));
    for (const label of placeLabels(this.zoneLabels(view), taken)) this.drawText(label);
  }

  /** Dots of corps, signs of fights and names, as on a map that is seen from far away. */
  private drawFar(view: View, level: 'countries' | 'provinces', scene: Scene, widthOf: WidthOf): void {
    const { context, game: { bundle } } = this;
    const dots = dotsOf(scene, bundle.map, bundle.style, view, level);
    drawDots(context, dots);
    const lands = level === 'countries' ? placeLabels(this.geographyLabels(view)) : [];
    for (const label of lands) this.drawText(label);
    for (const spot of this.farNamesOf(view, level, [...dots, ...lands], widthOf)) this.drawSpot(spot);
  }

  private farNamesOf(view: View, level: 'countries' | 'provinces', taken: readonly Taken[], widthOf: WidthOf): readonly Spot[] {
    const { bundle, state, revision } = this.game;
    const known = this.farNames.get(level);
    if (known?.view === view && known.revision === revision) return known.spots;
    const spots = (level === 'countries' ? countryNames : provinceNames)(bundle, state, view, widthOf, taken);
    this.farNames.set(level, { view, revision, spots });
    return spots;
  }

  private drawSpot({ lines, x, y, size }: Spot): void {
    const { context } = this;
    context.font = `700 ${size}px ${FONT}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.lineJoin = 'round';
    context.strokeStyle = NAME_EDGE;
    context.lineWidth = Math.max(3, size * 0.24);
    context.fillStyle = this.game.bundle.style.ink;
    lines.forEach((line, i) => {
      const at = y + (i - (lines.length - 1) / 2) * size * 0.95;
      context.strokeText(line, x, at);
      context.fillText(line, x, at);
    });
  }

  /** Worked out once per change of the state, never per frame. */
  private currentScene(): Scene {
    const { world, state, events, revision } = this.game;
    if (this.scene && this.sceneAt === revision) return this.scene;
    this.sceneAt = revision;
    this.scene = sceneOf(world, state, events);
    this.hasTravellers = this.scene.orders.some((order) => this.crossings.travels(order));
    this.capitalOf = new Map(state.factions.flatMap((faction, i) => (faction.alive ? [[faction.capital, i] as const] : [])));
    return this.scene;
  }

  /** A line around the selected province, or around all that are chosen. */
  private drawChosen(view: View, dpr: number, { selected, chosen }: Marks, ringAt: (province: number) => string): void {
    const { context, game: { bundle: { style } } } = this;
    const provinces = new Set([...(selected === null ? [] : [selected]), ...(chosen ?? [])]);
    if (provinces.size === 0) return;
    context.save();
    context.setTransform(view.k * dpr, 0, 0, view.k * dpr, -view.x * view.k * dpr, -view.y * view.k * dpr);
    context.lineJoin = 'round';
    for (const [colorAt, width] of [[() => style.ink, CHOSEN_LINE + 5], [ringAt, CHOSEN_LINE]] as const) {
      context.lineWidth = width / view.k;
      for (const province of provinces) {
        context.strokeStyle = colorAt(province);
        context.stroke(this.outlineOf(province));
      }
    }
    context.restore();
  }

  private outlineOf(index: number): Path2D {
    const known = this.outlines.get(index);
    if (known) return known;
    const path = new Path2D();
    const { map, outlines } = this.game.bundle;
    for (const ring of outlines[map.provinces[index]?.id ?? ''] ?? []) {
      ring.forEach(([x, y], i) => (i === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
      path.closePath();
    }
    this.outlines.set(index, path);
    return path;
  }

  private drawZoneLines(view: View, dpr: number): void {
    const { context, game } = this;
    context.save();
    context.setTransform(view.k * dpr, 0, 0, view.k * dpr, -view.x * view.k * dpr, -view.y * view.k * dpr);
    context.strokeStyle = game.bundle.style.coast;
    context.lineWidth = ZONE_LINE.width / view.k;
    context.setLineDash(ZONE_LINE.dash.map((length) => length / view.k));
    context.stroke(this.zoneLines);
    context.restore();
  }

  private drawRivers(view: View, dpr: number, lod: Lod): void {
    const { context, game } = this;
    context.save();
    context.setTransform(view.k * dpr, 0, 0, view.k * dpr, -view.x * view.k * dpr, -view.y * view.k * dpr);
    context.lineCap = context.lineJoin = 'round';
    context.strokeStyle = lod === 'close' ? CLOSE_RIVER : game.bundle.style.river;
    for (const { path, width } of this.rivers) {
      context.lineWidth = Math.max((width * Math.min(1.6, 0.5 + view.k * 0.3)) / view.k, width * 0.22);
      context.stroke(path);
    }
    context.restore();
  }

  private drawMountains(view: View, dpr: number, { mid, close }: { mid: number; close: number }): void {
    const { context, game, hills } = this;
    if (hills) return this.inMap(view, dpr, () => drawHills(context, hills, view.k, mid * HILLS.mid + close * HILLS.close));
    context.beginPath();
    for (const [mx, my, size] of game.bundle.map.mountains) {
      const [x, y] = toScreen(view, mx, my);
      const s = size * view.k;
      if (x < -s || y < -s || x > view.w + s || y > view.h + s) continue;
      context.moveTo(x - s, y + s * 0.45);
      context.lineTo(x - s * 0.1, y - s * 0.6);
      context.lineTo(x + s, y + s * 0.45);
      context.moveTo(x - s * 0.1, y - s * 0.6);
      context.lineTo(x + s * 0.2, y + s * 0.3);
      context.moveTo(x + s * 0.2, y - s * 0.35);
      context.lineTo(x + s * 0.5, y + s * 0.35);
    }
    context.strokeStyle = game.bundle.style.mountain;
    context.lineWidth = Math.min(0.7 * view.k, 1.3);
    context.stroke();
  }

  private geographyLabels(view: View): LabelItem[] {
    const { map, style } = this.game.bundle;
    const size = clamp(13 + view.k * 9, 14, 34);
    const labels: LabelItem[] = [];
    const add = (text: string, wx: number, wy: number, color: string) => {
      const [x, y] = toScreen(view, wx, wy);
      labels.push(this.label(text, x, y, size, 1, color));
    };
    for (const region of map.regions) add(region.name, region.x, region.y, style.ink);
    for (const label of map.labels) {
      if (label.maxZoom !== undefined && view.k >= label.maxZoom) continue;
      add(label.text, label.x, label.y, label.kind === 'sea' ? SEA_TEXT : MUTED_TEXT);
    }
    return labels;
  }

  /** Names of the sea zones, which give way to everything else. */
  private zoneLabels(view: View): LabelItem[] {
    return this.game.bundle.map.seas.map(({ name, x, y }) => {
      const [sx, sy] = toScreen(view, x, y);
      return this.label(name, sx, sy + 12, 17, 0, SEA_TEXT);
    });
  }

  private drawProvince(index: number, x: number, y: number, k: number, lod: Lod, labels: LabelItem[], signs: Taken[], scene: Scene): void {
    const { context, game } = this;
    const { map, style } = game.bundle;
    const province = map.provinces[index];
    if (!province) return;
    const owner = game.state.owner[index] ?? 0;
    const cloth = colorOf(style, scene.relations[holderOf(game.state, index) - 1] ?? 'other');
    const capital = this.capitalOf.get(index);
    const radius = symbolRadius(k);
    const buildings = scene.townOf(index).buildings;
    const main = buildings.filter((id) => this.showAt.get(id) === 'mid');

    main.forEach((id, i) => this.drawImage('buildings', id, x + (i - (main.length - 1) / 2) * radius * 2.4, y, radius * 2.2, cloth));
    if (main.length === 0 && capital !== undefined) {
      context.beginPath();
      context.arc(x, y, 4, 0, 7);
      context.fillStyle = cloth;
      context.fill();
      context.strokeStyle = '#fff';
      context.lineWidth = 1.2;
      context.stroke();
    }

    // What goes on here stands beside the symbol; without one below the middle, where no card covers it.
    const marks = [...(scene.works.has(index) ? ['work'] : []), ...(scene.riots.has(index) ? ['riot'] : [])];
    const markSize = clamp(radius * 1.5, MARK_SIZES[0], MARK_SIZES[1]);
    const hasSymbol = main.length > 0;
    const [markX, markY] = hasSymbol ? [x + main.length * radius * 1.2 + markSize / 2, y] : [x - ((marks.length - 1) * markSize) / 2, y + 6 + markSize / 2];
    const drawn = marks.filter((id, i) => this.drawImage('marks', id, markX + i * markSize, markY, markSize, cloth));
    drawn.forEach((_, i) => signs.push({ x: markX + i * markSize, y: markY, w: markSize, h: markSize }));

    const wall = scene.walls.get(index);
    const marksEnd = drawn.length > 0 ? 6 + markSize : 0;
    const symbolEnd = y + (hasSymbol ? radius * 1.1 : marksEnd);
    if (wall !== undefined) drawWallBar(context, x, symbolEnd + 3, k, wall, cloth);
    let below = symbolEnd + (wall === undefined ? 10 : 20);
    const addName = (text: string, size: number, priority: number, color: string) => {
      labels.push(this.label(text, x, below, size, priority, color));
      below += size * 1.05;
    };
    // A capital still held by its lord carries the lord's name.
    const lord = capital !== undefined && owner === capital + 1 ? game.state.factions[capital]?.name : undefined;
    if (lord) {
      addName(lord, clamp(12 + k * 1.6, 13, 20), 3, style.ink);
      const label = labels.at(-1);
      // Right, left, then above the symbol: seats can be close together.
      const side = radius + 6 + (label?.w ?? 0) / 2;
      const toMiddle = y - (label?.y ?? y);
      if (label) label.alternatives = [[side, toMiddle], [-side, toMiddle], [0, 2 * toMiddle]];
    }
    const showName = k > ALL_NAMES_ZOOM || isDetailed(lod) || (owner === 0 && k > UNOWNED_NAMES_ZOOM);
    if (showName) addName(province.name, isDetailed(lod) ? 17 : 14, 2, MUTED_TEXT);

    if (!isDetailed(lod)) return;
    const row = buildings.filter((id) => this.showAt.get(id) !== 'mid');
    const size = Math.min(38, k * 4.6);
    row.forEach((id, i) => this.drawImage('buildings', id, x + (i - (row.length - 1) / 2) * (size + 5), below + size / 2, size, cloth));
  }

  /** Tells whether there was an image to draw. */
  private drawImage(kind: SymbolKind, id: string, x: number, y: number, size: number, cloth: string): boolean {
    const image = this.symbols.get(kind, id, cloth, size * this.dpr);
    if (image) this.context.drawImage(image, x - size / 2, y - size / 2, size, size);
    return image !== null;
  }

  private widthOf(text: string, size: number, weight: number): number {
    const key = `${weight}/${size}/${text}`;
    const known = this.widths.get(key);
    if (known !== undefined) return known;
    this.context.font = `${weight} ${size}px ${FONT}`;
    const width = this.context.measureText(text).width;
    // Every number of men is a new text, so the list would grow for as long as a game lasts.
    if (this.widths.size > MAX_WIDTHS) this.widths.clear();
    this.widths.set(key, width);
    return width;
  }

  private label(text: string, x: number, y: number, size: number, priority: number, color: string): LabelItem {
    const rounded = Math.round(size);
    const w = this.widthOf(text, rounded, 600) + 4;
    return { text, x, y, w, h: rounded * 1.05, size: rounded, priority, color };
  }

  private drawText({ text, x, y, size, color }: LabelItem): void {
    const { context } = this;
    context.font = `600 ${size}px ${FONT}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.lineJoin = 'round';
    context.strokeStyle = '#ffffffdd';
    context.lineWidth = size * 0.28;
    context.strokeText(text, x, y);
    context.fillStyle = color ?? MUTED_TEXT;
    context.fillText(text, x, y);
  }
}
