import type { Relation } from '../core/diplomacy.ts';
import type { SymbolStyle } from '../core/packs/types.ts';
import { colorOf } from './scene.ts';

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Goes from one colour (0) to another (1). */
export function mix(from: string, to: string, share: number): string {
  const goal = channels(to);
  return `#${channels(from).map((channel, i) => Math.round(channel + ((goal[i] ?? 0) - channel) * share).toString(16).padStart(2, '0')).join('')}`;
}

/** How light a colour looks, from 0 to 1. */
function lightnessOf(hex: string): number {
  const [red = 0, green = 0, blue = 0] = channels(hex);
  return (red * 0.299 + green * 0.587 + blue * 0.114) / 255;
}

/** The colour itself, or a lighter one when it would be lost on a dark panel. */
export const onDark = (hex: string): string => (lightnessOf(hex) < 0.4 ? mix(hex, '#ffffff', 0.45) : hex);

/** `band` is the ribbon behind the frame, `trim` the thin line inside the frame, `text` stands out from both. */
export interface CardColors { frame: string; band: string; trim: string; text: string }

export function cardColors(style: SymbolStyle, relation: Relation): CardColors {
  const frame = relation === 'other' ? style.neutralColor : colorOf(style, relation);
  const isLight = lightnessOf(frame) > 0.6;
  return { frame, band: mix(frame, '#000000', isLight ? 0.2 : 0.35), trim: mix(frame, '#ffffff', 0.55), text: isLight ? style.ink : '#ffffff' };
}
