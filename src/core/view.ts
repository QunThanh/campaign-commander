import type { Box, MapPack, Point, ZoomSteps } from './packs/types.ts';

/** Camera: (x, y) is the world point at the top-left corner, k is CSS pixels per world unit. */
export interface View { x: number; y: number; k: number; w: number; h: number }
export interface Limits { bounds: Box; maxZoom: number }
export type Lod = 'countries' | 'provinces' | 'mid' | 'near' | 'close';

const MAX_WHEEL_STEP = 1.35;
const PINCH_SPEED = 0.01;
const PIXEL_SPEED = 0.0016;
const LINE_SPEED = 0.05;

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

/** The smallest box around some points, or null without any. */
export function boxOf(points: readonly Point[]): Box | null {
  if (points.length === 0) return null;
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return box;
}

/** A box made larger on every side by a share of its size. */
export function grow([x0, y0, x1, y1]: Box, share: number): Box {
  const dx = (x1 - x0) * share;
  const dy = (y1 - y0) * share;
  return [x0 - dx, y0 - dy, x1 + dx, y1 + dy];
}

/** The box made wider or higher until its width is `shape` times its height. */
export function shaped([x0, y0, x1, y1]: Box, shape: number): Box {
  const [w, h] = [x1 - x0, y1 - y0];
  const [right, down] = [Math.max(0, h * shape - w) / 2, Math.max(0, w / shape - h) / 2];
  return [x0 - right, y0 - down, x1 + right, y1 + down];
}

export const toWorld = (v: View, sx: number, sy: number): Point => [sx / v.k + v.x, sy / v.k + v.y];
export const toScreen = (v: View, x: number, y: number): Point => [(x - v.x) * v.k, (y - v.y) * v.k];

/** The whole map fits on screen in both directions, with a small margin. */
export const minZoom = (v: View, { bounds }: Limits): number =>
  Math.min(Math.max(v.w, 1) / (bounds[2] - bounds[0]), Math.max(v.h, 1) / (bounds[3] - bounds[1])) / 1.07;

/** Places a world point at the centre of the screen, keeping it inside the map. */
function centre(v: View, cx: number, cy: number, { bounds }: Limits): View {
  return { ...v, x: clamp(cx, bounds[0], bounds[2]) - v.w / v.k / 2, y: clamp(cy, bounds[1], bounds[3]) - v.h / v.k / 2 };
}

export function zoomAt(v: View, factor: number, sx: number, sy: number, limits: Limits): View {
  const [x, y] = toWorld(v, sx, sy);
  const k = clamp(v.k * factor, minZoom(v, limits), limits.maxZoom);
  const zoomed = { ...v, k, x: x - sx / k, y: y - sy / k };
  const [cx, cy] = toWorld(zoomed, v.w / 2, v.h / 2);
  return centre(zoomed, cx, cy, limits);
}

export function panBy(v: View, dx: number, dy: number, limits: Limits): View {
  const [cx, cy] = toWorld(v, v.w / 2 - dx, v.h / 2 - dy);
  return centre(v, cx, cy, limits);
}

export function fit(v: View, box: Box, limits: Limits): View {
  const width = Math.max(box[2] - box[0], 1e-6);
  const height = Math.max(box[3] - box[1], 1e-6);
  const k = clamp(Math.min(Math.max(v.w, 1) / width, Math.max(v.h, 1) / height), minZoom(v, limits), limits.maxZoom);
  return centre({ ...v, k }, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2, limits);
}

export function resize(v: View, w: number, h: number, limits: Limits): View {
  const [cx, cy] = toWorld(v, v.w / 2, v.h / 2);
  const sized = { ...v, w, h };
  return centre({ ...sized, k: clamp(v.k, minZoom(sized, limits), limits.maxZoom) }, cx, cy, limits);
}

/** Zoom factor for one wheel event. Trackpad pinches arrive as wheel events with ctrlKey set. */
export function wheelFactor(e: { deltaY: number; deltaMode: number; ctrlKey: boolean }): number {
  const speed = e.ctrlKey ? PINCH_SPEED : e.deltaMode === 0 ? PIXEL_SPEED : LINE_SPEED;
  return clamp(Math.exp(-e.deltaY * speed), 1 / MAX_WHEEL_STEP, MAX_WHEEL_STEP);
}

/** What the map shows at a zoom. A threshold belongs to the level it opens, except `near`. */
export function lodOf(k: number, { names = 0, mid, near, close = Infinity }: ZoomSteps): Lod {
  if (k < names) return 'countries';
  if (k < mid) return 'provinces';
  if (k >= close) return 'close';
  return k > near ? 'near' : 'mid';
}
/** Corps are only dots. */
export const isFar = (lod: Lod): boolean => lod === 'countries' || lod === 'provinces';
/** Cards have their full size. */
export const isDetailed = (lod: Lod): boolean => lod === 'near' || lod === 'close';

/** The share of the zoom on both sides of a threshold in which two levels blend. */
const FADE = 0.035;
/** How much of each level is shown; they add up to 1. 'near' is a part of `mid`. */
export function levelWeights(k: number, { names = 0, mid, close = Infinity }: ZoomSteps): { countries: number; provinces: number; mid: number; close: number } {
  const reached = (from: number): number => {
    if (from <= 0) return 1;
    return from === Infinity ? 0 : clamp((Math.log(k / from) / Math.log(1 + FADE) + 1) / 2, 0, 1);
  };
  const [first, second, third] = [reached(names), reached(mid), reached(close)];
  return { countries: 1 - first, provinces: first * (1 - second), mid: first * second * (1 - third), close: first * second * third };
}

/** A little above the threshold, so that nothing of the level before is left. */
const INSIDE = 1.04;
/** Where a game begins: the home of the map, or as much of it as shows the cards of corps. `seat` is then kept in sight. */
export function homeView(v: View, { home, zoom }: Pick<MapPack, 'home' | 'zoom'>, seat: Point | null, limits: Limits): View {
  const whole = fit(v, home, limits);
  const k = Math.min(zoom.mid * INSIDE, limits.maxZoom);
  if (whole.k >= k) return whole;
  const middleOf = (from: number, to: number, size: number, wanted: number): number => (to - from <= size ? (from + to) / 2 : clamp(wanted, from + size / 2, to - size / 2));
  const [x0, y0, x1, y1] = home;
  const [x, y] = seat ?? [(x0 + x1) / 2, (y0 + y1) / 2];
  return centre({ ...v, k }, middleOf(x0, x1, v.w / k, x), middleOf(y0, y1, v.h / k, y), limits);
}
