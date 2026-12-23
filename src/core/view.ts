import type { Box, Point } from './packs/types.ts';

/** Camera: (x, y) is the world point at the top-left corner, k is CSS pixels per world unit. */
export interface View { x: number; y: number; k: number; w: number; h: number }
export interface Limits { bounds: Box; maxZoom: number }
export type Lod = 'far' | 'mid' | 'near';

const MAX_WHEEL_STEP = 1.35;
const PINCH_SPEED = 0.01;
const PIXEL_SPEED = 0.0016;
const LINE_SPEED = 0.05;

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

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

export function lodOf(k: number, zoom: { mid: number; near: number }): Lod {
  if (k < zoom.mid) return 'far';
  return k > zoom.near ? 'near' : 'mid';
}
