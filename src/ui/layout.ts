import type { CSSProperties } from 'react';
import type { Box, Bundle } from '../core/packs/types.ts';
import { boxOf, grow } from '../core/view.ts';

/** CSS pixels. The panel of what is selected stands at the left, in low windows beside the rail. */
export const RAIL = 62;
export const DETAILS = 422;
/** How far panels may cover the map from the left. What the player asks to see is put beside them. */
export const COVERED = RAIL + DETAILS;

/** The most room the small map takes. */
const MINI = { w: 181, h: 232 };
/** The buttons above the small map, which a narrow one does not make narrower, and the edge at its left. */
const MINI_BAR = 176;
const MINI_EDGE = 3;

export const wholeMapOf = ({ map, outlines }: Bundle): Box => grow(boxOf(Object.values(outlines).flat(2)) ?? map.bounds, 0.03);

/** The small map: all the land, as large as there is room for. */
export function miniSizeOf(bundle: Bundle): { width: number; height: number } {
  const [x0, y0, x1, y1] = wholeMapOf(bundle);
  const scale = Math.min(MINI.w / (x1 - x0), MINI.h / (y1 - y0));
  return { width: Math.round((x1 - x0) * scale), height: Math.round((y1 - y0) * scale) };
}

/** What the style sheet has to know about the size of things. */
export const layoutOf = (bundle: Bundle): CSSProperties =>
  ({ '--rail': `${RAIL}px`, '--details': `${DETAILS}px`, '--mini': `${Math.max(MINI_BAR, miniSizeOf(bundle).width) + MINI_EDGE}px` }) as CSSProperties;
