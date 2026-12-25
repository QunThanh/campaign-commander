import type { Relation } from '../core/diplomacy.ts';
import type { Point, SymbolStyle } from '../core/packs/types.ts';
import { cardLayout, FONT, markOf, type CardBox, type CardLayout } from './cards.ts';
import { cardColors, type CardColors } from './colors.ts';
import type { SymbolSet } from './symbols.ts';

/** What the player has chosen, on cards and on the map. */
export const SELECTED_RING = '#ffd873';
const GOLD = '#ffd34d';
const TOP_RANK = 4; // three stars
const TWO_TONES_FROM = 32; // frame size from which the ribbon has a lighter edge
const PLANKS_FROM = 30; // frame size from which a ship shows its planks

type Context = CanvasRenderingContext2D;
interface Look { symbols: SymbolSet; style: SymbolStyle; dpr: number }

function trace(target: Context | Path2D, points: readonly Point[]): void {
  points.forEach(([x, y], i) => (i === 0 ? target.moveTo(x, y) : target.lineTo(x, y)));
}

/** A rectangle for us, a square for allies, a diamond for enemies and a clover for everybody else. */
function framePath(relation: Relation, cx: number, cy: number, { size: s, frameW: w, frameH: h }: CardLayout): Path2D {
  const path = new Path2D();
  if (relation === 'self' || relation === 'ally') {
    path.rect(cx - w / 2, cy - h / 2, w, h);
    return path;
  }
  if (relation === 'enemy') {
    trace(path, [[cx, cy - h / 2], [cx + w / 2, cy], [cx, cy + h / 2], [cx - w / 2, cy]]);
    path.closePath();
    return path;
  }
  const away = s * 0.31;
  const radius = w / 2 - away;
  for (const [dx, dy] of [[0, -away], [away, 0], [0, away], [-away, 0]] as const) {
    path.moveTo(cx + dx + radius, cy + dy);
    path.arc(cx + dx, cy + dy, radius, 0, 7);
  }
  path.rect(cx - away, cy - away, away * 2, away * 2);
  return path;
}

/** The ribbon with forked ends behind the frame. */
function ribbonPath({ x, w, cy }: CardBox, { bandH, notch }: CardLayout): Path2D {
  const path = new Path2D();
  const [top, bottom, right] = [cy - bandH / 2, cy + bandH / 2, x + w];
  trace(path, [[x, top], [right, top], [right - notch, cy], [right, bottom], [x, bottom], [x + notch, cy]]);
  path.closePath();
  return path;
}

/** Where the parts of the ship under a card at sea are. The bow is on the right. */
interface Ship { stern: number; bow: number; deck: number; keel: number; s: number }
const shipOf = ({ x, w, cy }: CardBox, { size: s, stern, bow }: CardLayout): Ship =>
  ({ stern: x + stern + s * 0.04, bow: x + w - bow - s * 0.04, deck: cy + s * 0.4, keel: cy + s * 0.92, s });

/** The edge of the ship from the stern to the bow, `down` lower than the rail. */
function sheer(path: Path2D | Context, { stern, bow, deck, s }: Ship, down = 0): void {
  path.moveTo(stern - s * 0.46, deck - s * 0.52 + down);
  path.bezierCurveTo(stern - s * 0.3, deck - s * 0.12 + down, stern - s * 0.1, deck + down, stern + s * 0.22, deck + down);
  path.lineTo(bow - s * 0.3, deck + down);
  path.bezierCurveTo(bow + s * 0.12, deck + down, bow + s * 0.36, deck - s * 0.2 + down, bow + s * 0.6, deck - s * 0.72 + down);
}

function hullPath(ship: Ship): Path2D {
  const { stern, bow, deck, keel, s } = ship;
  const path = new Path2D();
  sheer(path, ship);
  // The stem runs back under the bow, the stern is steeper.
  path.bezierCurveTo(bow + s * 0.6, deck - s * 0.1, bow + s * 0.3, keel - s * 0.02, bow - s * 0.22, keel);
  path.lineTo(stern + s * 0.16, keel);
  path.bezierCurveTo(stern - s * 0.24, keel, stern - s * 0.5, deck + s * 0.1, stern - s * 0.46, deck - s * 0.52);
  path.closePath();
  return path;
}

/** What stands on deck in place of the ribbon, without forked ends. */
function platePath({ x, w, cy }: CardBox, { bandH, size: s, stern, bow }: CardLayout): Path2D {
  const path = new Path2D();
  path.roundRect(x + stern + s * 0.1, cy - bandH / 2, w - stern - bow - s * 0.2, bandH + s * 0.12, [s * 0.1, s * 0.1, 0, 0]);
  return path;
}

/** Rail, planks and the strip at the water line, all inside the hull. */
function drawPlanks(context: Context, ship: Ship, hull: Path2D, { frame, trim }: CardColors): void {
  const { stern, bow, keel, s } = ship;
  context.save();
  context.clip(hull);
  context.fillStyle = frame;
  context.globalAlpha = 0.55;
  context.fillRect(stern - s, keel - s * 0.13, bow - stern + s * 2, s * 0.2);
  context.globalAlpha = 1;
  context.strokeStyle = trim;
  context.lineWidth = Math.max(2, s * 0.15);
  context.beginPath();
  sheer(context, ship);
  context.stroke();
  if (s > PLANKS_FROM) {
    context.globalAlpha = 0.45;
    context.lineWidth = Math.max(0.8, s * 0.028);
    context.beginPath();
    sheer(context, ship, s * 0.235);
    context.stroke();
  }
  context.restore();
}

/** The tab above the frame that carries the name. */
function tabPath({ cx, y }: CardBox, { tabW, tabH, size }: CardLayout): Path2D {
  const path = new Path2D();
  path.roundRect(cx - tabW / 2, y, tabW, tabH + 3, [size * 0.1, size * 0.1, 0, 0]);
  return path;
}

/** Strokes and crosses are drawn, not written, so that they stay sharp. */
function drawMark(context: Context, mark: string, x: number, top: number, h: number): void {
  const isCross = mark.startsWith('X');
  const [wide, gap] = isCross ? [h * 0.9, h * 0.4] : [0, h * 0.55];
  const left = x - (mark.length * wide + (mark.length - 1) * gap) / 2;
  context.beginPath();
  [...mark].forEach((_, i) => {
    const at = left + i * (wide + gap);
    trace(context, [[at, top], [at + wide, top + h]]);
    if (isCross) trace(context, [[at + wide, top], [at, top + h]]);
  });
  context.lineCap = 'butt';
  context.lineWidth = Math.max(1.6, h * 0.24);
  context.stroke();
}

function drawStrength(context: Context, { cy, item: { men } }: CardBox, layout: CardLayout, style: SymbolStyle, x: number): void {
  const { textH: h } = layout;
  if (men === null) {
    context.font = `700 ${h * 2.1}px ${FONT}`;
    context.fillText('?', x, cy + h * 0.1);
    return;
  }
  const [markH, gap] = [h * 0.8, h * 0.38];
  const top = cy - (markH + gap + h) / 2;
  drawMark(context, markOf(style.sizeMarks, men), x, top, markH);
  context.font = `700 ${layout.menSize}px ${FONT}`;
  context.fillText(layout.men, x, top + markH + gap + h * 0.54);
}

function starPoints(cx: number, cy: number, radius: number): Point[] {
  return Array.from({ length: 10 }, (_, i): Point => {
    const reach = i % 2 === 0 ? radius : radius * 0.46;
    return [cx + Math.sin((i * Math.PI) / 5) * reach, cy - Math.cos((i * Math.PI) / 5) * reach];
  });
}

/** A bar for the first rank, then one to three stars above each other. */
function drawRank(context: Context, rank: number, x: number, cy: number, size: number): void {
  const [stars, radius] = [rank - 1, size * 0.135];
  context.beginPath();
  if (stars === 0) context.rect(x - size * 0.1, cy - size * 0.045, size * 0.2, size * 0.09);
  for (let i = 0; i < stars; i++) {
    trace(context, starPoints(x, cy + (i - (stars - 1) / 2) * radius * 1.9 + radius * 0.08, radius));
    context.closePath();
  }
  context.fillStyle = GOLD;
  context.fill();
}

function drawStrain(context: Context, { x, w, cy, item }: CardBox, style: SymbolStyle): void {
  if (!item.strain) return;
  const text = `−${Math.round(item.strain.loss * 100)}%`;
  context.font = `700 13px ${FONT}`;
  const width = context.measureText(text).width + 10;
  // Beside the card, so it covers neither the number nor the card stacked above.
  const cx = x + w + width / 2 + 5;
  context.beginPath();
  context.roundRect(cx - width / 2, cy - 9, width, 18, 9);
  context.fillStyle = '#fff';
  context.fill();
  context.strokeStyle = style.ink;
  context.lineWidth = 1.8;
  context.setLineDash(item.strain.cutOff ? [3, 2] : []);
  context.stroke();
  context.setLineDash([]);
  context.fillStyle = style.ink;
  context.fillText(text, cx, cy + 0.5);
}

/** The frame in two flat tones with a thin line inside. */
function drawFrame(context: Context, box: CardBox, path: Path2D, layout: CardLayout, { frame, trim, text }: CardColors, style: SymbolStyle): void {
  const { cx, cy } = box;
  const { frameW: w, frameH: h, size, line } = layout;
  context.lineJoin = 'miter';
  context.strokeStyle = style.ink;
  context.lineWidth = line * 2;
  context.stroke(path);
  context.fillStyle = frame;
  context.fill(path);
  context.save();
  context.clip(path);
  context.fillStyle = '#fff';
  context.globalAlpha = text === style.ink ? 0.4 : 0.13;
  context.fillRect(cx - w / 2, cy - h / 2, w, h / 2);
  // A clover is made of circles that overlap, so a line along them would run through its middle.
  if (box.item.relation !== 'other') {
    const isTop = box.item.rank === TOP_RANK;
    context.globalAlpha = isTop ? 1 : 0.75;
    context.strokeStyle = isTop ? GOLD : trim;
    context.lineWidth = Math.max(2.4, size * 0.1);
    context.stroke(path);
  }
  context.restore();
}

/** Draws a corps as one piece: the arm in the frame of its side, its name on top, its rank on the left, its size and men on the right. At sea all of it stands on a ship. */
export function drawCard(context: Context, box: CardBox, isSelected: boolean, { symbols, style, dpr }: Look): void {
  const { x, y, w, cx, cy, item } = box;
  const layout = cardLayout(box);
  const { size, line, frameW } = layout;
  const colors = cardColors(style, item.relation);
  const frame = framePath(item.relation, cx, cy, layout);
  const ship = shipOf(box, layout);
  const hull = item.atSea ? hullPath(ship) : null;
  const plates = [...(hull ? [platePath(box, layout), hull] : [ribbonPath(box, layout)]), ...(layout.tabW > 0 ? [tabPath(box, layout)] : [])];
  context.save();
  context.textAlign = 'center';
  context.textBaseline = 'middle';

  // One rim around everything makes it a single piece.
  context.lineJoin = 'round';
  const rims = [[isSelected ? SELECTED_RING : '#fff', line * 2 + (isSelected ? 8 : 3.4)], [style.ink, line * 2]] as const;
  for (const [color, width] of rims) {
    context.strokeStyle = color;
    context.lineWidth = width;
    for (const path of [...plates, frame]) context.stroke(path);
  }
  context.fillStyle = colors.band;
  for (const path of plates) context.fill(path);
  if (hull) drawPlanks(context, ship, hull, colors);
  if (!hull && size > TWO_TONES_FROM) {
    context.fillStyle = colors.trim;
    context.globalAlpha = 0.28;
    context.fillRect(x + line, cy - layout.bandH / 2, w - line * 2, size * 0.07);
    context.globalAlpha = 1;
  }
  drawFrame(context, box, frame, layout, colors, style);

  const image = item.image === null ? null : symbols.get('units', item.image, colors.text, layout.imageSize * dpr, colors.frame);
  if (image) context.drawImage(image, cx - layout.imageSize / 2, cy - layout.imageSize / 2, layout.imageSize, layout.imageSize);
  context.fillStyle = context.strokeStyle = colors.text;
  if (item.image === null) {
    context.font = `700 ${size * 0.74}px ${FONT}`;
    context.fillText('?', cx, cy + size * 0.04);
  }
  drawStrength(context, box, layout, style, cx + frameW / 2 + layout.strengthAt);
  if (item.rank > 0) drawRank(context, item.rank, cx - frameW / 2 - layout.rankAt, cy, size);
  if (layout.tabW > 0) {
    context.fillStyle = colors.text;
    context.font = `700 ${layout.nameSize}px ${FONT}`;
    context.fillText(layout.name, cx, y + layout.tabH * 0.56);
  }
  drawStrain(context, box, style);
  context.restore();
}
