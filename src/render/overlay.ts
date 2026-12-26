import type { Game } from '../core/game.ts';
import { placeAt } from '../core/places.ts';
import type { BattlePlay, Watched } from './battle/play.ts';
import type { Fight } from './fights.ts';
import { holderOf } from '../core/state.ts';
import { lodOf, toScreen, type Lod, type View } from '../core/view.ts';
import { FONT, placeCards, symbolRadius, type CardBox } from './cards.ts';
import { Crossings } from './crossings.ts';
import { drawCard, SELECTED_RING } from './drawCard.ts';
import { placeLabels, type LabelItem, type Taken } from './labels.ts';
import type { Marks } from './mapLayer.ts';
import { drawMarks, drawOrders, drawWallBar, EdgeLayer } from './orders.ts';
import { colorOf, sceneOf, type Scene } from './scene.ts';
import type { SymbolKind, SymbolSet } from './symbols.ts';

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
const FAR_MARK = 6; // side of the squares that stand for corps on the whole map

/** Everything drawn above the map with the 2D canvas: rivers, mountains, symbols and names. */
export class Overlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly game: Game;
  private readonly symbols: SymbolSet;
  private readonly battles: BattlePlay;
  private readonly edges: EdgeLayer;
  private readonly crossings: Crossings;
  private readonly rivers: { path: Path2D; width: number }[];
  /** Borders between sea zones. */
  private readonly zoneLines = new Path2D();
  private capitalOf = new Map<number, number>();
  private scene: Scene | null = null;
  private hasTravellers = false;
  private lod: Lod = 'far';
  private sceneAt = -1;
  private boxes: CardBox[] = [];
  /** With the cards that a scene draws itself. */
  private placed: CardBox[] = [];
  private readonly showAt: Map<string, 'mid' | 'near'>;
  private readonly widths = new Map<string, number>();
  private readonly outlines = new Map<number, Path2D>();
  private dpr = 1;

  constructor(canvas: HTMLCanvasElement, game: Game, symbols: SymbolSet, battles: BattlePlay) {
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
    this.showAt = new Map(units.buildings.map((building) => [building.id, building.showAt]));
    for (const { border } of map.seaLinks) border.forEach(([x, y], i) => (i === 0 ? this.zoneLines.moveTo(x, y) : this.zoneLines.lineTo(x, y)));
    this.rivers = map.rivers.map(({ lines, width }) => {
      const path = new Path2D();
      for (const line of lines) line.forEach(([x, y], i) => (i === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
      return { path, width };
    });
  }

  /** Text widths measured before the fonts arrived are wrong. */
  fontsChanged(): void {
    this.widths.clear();
  }

  /** Cards of the last frame, in the order they were drawn. */
  get cards(): readonly CardBox[] {
    return this.boxes;
  }

  /** Whether any card moves with the days, so that nothing is painted for nothing. */
  get isMoving(): boolean {
    return this.hasTravellers && this.lod !== 'far';
  }

  /** Plays the fights of the last turn that are in the window, from where the last frame has shown the cards. */
  begin(fights: readonly Fight[], view: View, now: number): Watched {
    return this.battles.begin(fights, view, this.placed, now);
  }

  /** Whether the next frame will look different although nothing has changed. */
  get isPlaying(): boolean {
    return this.battles.isPlaying;
  }

  /** `share`: how much of the turn has gone by. `now`: ms, for the scenes. */
  draw(view: View, marks: Marks, selected: ReadonlySet<number>, dpr: number, share = 0, now = 0): void {
    this.dpr = dpr;
    const { canvas, context, game } = this;
    const width = Math.round(view.w * dpr);
    const height = Math.round(view.h * dpr);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, view.w, view.h);

    const lod = lodOf(view.k, game.bundle.map.zoom);
    this.lod = lod;
    if (lod !== 'far') {
      this.drawZoneLines(view, dpr);
      this.drawRivers(view, dpr);
      this.drawMountains(view);
    }
    const { map, style } = game.bundle;
    const scene = this.currentScene();
    if (lod !== 'far') this.edges.draw(context, view, dpr, scene.edges);
    this.drawChosen(view, dpr, marks);
    drawOrders(context, view, scene, this.crossings, style);
    const widthOf = (text: string, size: number) => this.widthOf(text, size, 700);
    this.placed = placeCards(scene, game.bundle, view, widthOf, this.crossings, share);
    this.battles.update(now);
    // What a scene moves around is neither drawn twice nor clicked.
    this.boxes = this.placed.filter((box) => !this.battles.takes(box, now));
    const labels = this.geographyLabels(view);
    const signs: Taken[] = [];
    map.provinces.forEach((province, i) => {
      const [x, y] = toScreen(view, province.x, province.y);
      if (x < -MARGIN || y < -MARGIN || x > view.w + MARGIN || y > view.h + MARGIN) return;
      this.drawProvince(i, x, y, view.k, lod, labels, signs, scene);
    });
    if (lod === 'near') labels.push(...this.zoneLabels(view));
    const fights = lod === 'far' ? [] : drawMarks(context, view, { ...scene, fights: scene.fights.filter((place) => !this.battles.isOpen(place, now)) }, map, style);
    const taken = [...fights, ...signs, ...this.boxes.map(({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2, w, h: h + 4 }))];
    for (const label of placeLabels(labels, taken)) this.drawText(label);
    const look = { symbols: this.symbols, style, dpr };
    if (lod !== 'far') this.battles.drawGround(context, view, now);
    for (const box of this.boxes) drawCard(context, box, box.corps !== null && selected.has(box.corps), look);
    if (lod === 'far') return this.drawFarMarks(view, scene);
    this.battles.draw(context, view, now, dpr, this.placed, widthOf, (target, box) => drawCard(target, box, false, look));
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

  /** On the whole map corps are small squares in the colour of their side. */
  private drawFarMarks(view: View, scene: Scene): void {
    const { context, game: { bundle: { map, style } } } = this;
    context.strokeStyle = '#fff';
    context.lineWidth = 1.2;
    for (const [index, items] of scene.cards) {
      const place = placeAt(map, index);
      const relations = new Set(items.flatMap(({ men, relation }) => (men === null ? [] : [relation])));
      if (!place || relations.size === 0) continue;
      const [x, y] = toScreen(view, place.x, place.y);
      if (x < 0 || y < 0 || x > view.w || y > view.h) continue;
      [...relations].forEach((relation, i) => {
        context.fillStyle = colorOf(style, relation);
        context.fillRect(x - FAR_MARK / 2 + i * (FAR_MARK + 2), y - FAR_MARK - 4, FAR_MARK, FAR_MARK);
        context.strokeRect(x - FAR_MARK / 2 + i * (FAR_MARK + 2), y - FAR_MARK - 4, FAR_MARK, FAR_MARK);
      });
    }
  }

  /** A line around the selected province, or around all that are chosen. */
  private drawChosen(view: View, dpr: number, { selected, chosen }: Marks): void {
    const { context, game: { bundle: { style } } } = this;
    const provinces = new Set([...(selected === null ? [] : [selected]), ...(chosen ?? [])]);
    if (provinces.size === 0) return;
    context.save();
    context.setTransform(view.k * dpr, 0, 0, view.k * dpr, -view.x * view.k * dpr, -view.y * view.k * dpr);
    context.lineJoin = 'round';
    for (const [color, width] of [[style.ink, CHOSEN_LINE + 5], [SELECTED_RING, CHOSEN_LINE]] as const) {
      context.strokeStyle = color;
      context.lineWidth = width / view.k;
      for (const province of provinces) context.stroke(this.outlineOf(province));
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

  private drawRivers(view: View, dpr: number): void {
    const { context, game } = this;
    context.save();
    context.setTransform(view.k * dpr, 0, 0, view.k * dpr, -view.x * view.k * dpr, -view.y * view.k * dpr);
    context.lineCap = context.lineJoin = 'round';
    context.strokeStyle = game.bundle.style.river;
    for (const { path, width } of this.rivers) {
      context.lineWidth = Math.max((width * Math.min(1.6, 0.5 + view.k * 0.3)) / view.k, width * 0.22);
      context.stroke(path);
    }
    context.restore();
  }

  private drawMountains(view: View): void {
    const { context, game } = this;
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
    const buildings = game.state.buildings[index] ?? [];
    const main = lod === 'far' ? [] : buildings.filter((id) => this.showAt.get(id) === 'mid');

    main.forEach((id, i) => this.drawImage('buildings', id, x + (i - (main.length - 1) / 2) * radius * 2.4, y, radius * 2.2, cloth));
    if (main.length === 0 && capital !== undefined) {
      context.beginPath();
      context.arc(x, y, lod === 'far' ? 2.5 : 4, 0, 7);
      context.fillStyle = cloth;
      context.fill();
      context.strokeStyle = '#fff';
      context.lineWidth = 1.2;
      context.stroke();
    }
    if (lod === 'far') return;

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
    const showName = k > ALL_NAMES_ZOOM || lod === 'near' || (owner === 0 && k > UNOWNED_NAMES_ZOOM);
    if (showName) addName(province.name, lod === 'near' ? 17 : 14, 2, MUTED_TEXT);

    if (lod !== 'near') return;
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
