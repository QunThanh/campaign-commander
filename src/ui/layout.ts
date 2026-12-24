import type { CSSProperties } from 'react';

/** CSS pixels. The panel of what is selected stands at the left, in low windows beside the rail. */
export const RAIL = 62;
export const DETAILS = 422;
/** How far panels may cover the map from the left. What the player asks to see is put beside them. */
export const COVERED = RAIL + DETAILS;

export const LAYOUT = { '--rail': `${RAIL}px`, '--details': `${DETAILS}px` } as CSSProperties;
