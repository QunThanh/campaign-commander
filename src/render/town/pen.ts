import type { Point } from '../../core/packs/types.ts';
import { CORNERS, GATES } from './plan.ts';

export type Context = CanvasRenderingContext2D;
export const TAU = Math.PI * 2;
export const INK = '#3b3026';
/** Everything casts its shadow to the lower right, the longer the taller it is. */
export const SHADOW = '#2b211740';

/** A colour made darker below 0, lighter above. */
export function shade(hex: string, share: number): string {
  const goal = share < 0 ? 0 : 255;
  return `#${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).map((channel) => Math.round(channel + (goal - channel) * Math.abs(share)).toString(16).padStart(2, '0')).join('')}`;
}

export function trace(c: Context, points: readonly Point[], isClosed = true): void {
  c.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)));
  if (isClosed) c.closePath();
}

/** `width` 0: without an outline. */
export function shape(c: Context, points: readonly Point[], fill: string, width = 1.4): void {
  trace(c, points);
  paint(c, fill, width);
}
export function disc(c: Context, x: number, y: number, r: number, fill: string, width = 1.2): void {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  paint(c, fill, width);
}
function paint(c: Context, fill: string, width: number): void {
  c.fillStyle = fill;
  c.fill();
  if (width <= 0) return;
  c.strokeStyle = INK;
  c.lineWidth = width;
  c.stroke();
}

export function stroke(c: Context, points: readonly Point[], color: string, width: number, { dash = [], isClosed = false }: { dash?: number[]; isClosed?: boolean } = {}): void {
  trace(c, points, isClosed);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.setLineDash(dash);
  c.stroke();
  c.setLineDash([]);
}

export const box = (x: number, y: number, w: number, h: number): Point[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

export function at(c: Context, x: number, y: number, angle: number, draw: () => void): void {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  draw();
  c.restore();
}

/** Draws with a share of the strength that is set now. */
export function faint(c: Context, share: number, draw: () => void): void {
  c.save();
  c.globalAlpha *= share;
  draw();
  c.restore();
}

export const shadow = (c: Context, x: number, y: number, w: number, h: number, tall = 1.5): void => shape(c, [[x + w, y], [x + w + tall, y + tall], [x + w + tall, y + h + tall], [x + tall, y + h + tall], [x, y + h], [x + w, y + h]], SHADOW, 0);

// ---------- The ring of the wall ----------
/** Corners of a ring around the town, bent as its wall is. */
export const around = (r: number, bends: readonly number[]): Point[] => Array.from({ length: CORNERS }, (_, i): Point => {
  const [angle, reach] = [((i + 0.5) * TAU) / CORNERS, r * (bends[i] ?? 1)];
  return [Math.cos(angle) * reach, Math.sin(angle) * reach];
});
export const sidesOf = (ring: readonly Point[]): { from: Point; to: Point }[] => ring.map((from, i) => ({ from, to: ring[(i + 1) % ring.length] ?? from }));
export const between = ([ax, ay]: Point, [bx, by]: Point, t: number): Point => [ax + (bx - ax) * t, ay + (by - ay) * t];

/** Draws at every gate, turned outwards along +x. `reach`: how far out the gate lies, for a ring of radius 1. */
export const atGates = (c: Context, bends: readonly number[], draw: (reach: number) => void): void => GATES.forEach((angle, i) => at(c, 0, 0, angle, () => draw(Math.cos(TAU / 24) * (bends[i * 3] ?? 1))));

/** Which sides of a wall have fallen. `health`: 0 to 100. */
export const fallenSides = (health: number): ((side: number) => boolean) => {
  const broken = Math.round(((100 - health) / 100) * CORNERS);
  return (side) => (side * 5) % CORNERS < broken;
};
/** A tower falls with the walls on both of its sides. */
export const hasTower = (isFallen: (side: number) => boolean, corner: number): boolean => !(isFallen(corner) && isFallen((corner + CORNERS - 1) % CORNERS));
