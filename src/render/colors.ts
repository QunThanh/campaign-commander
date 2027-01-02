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

/** What the player has chosen is lined with one of these. #ffd873 first: it is the one the user wants wherever it can be seen. */
export const RINGS = ['#ffd873', '#1fd6e0'] as const;
/** From here on two colours are told apart at a glance. */
const APART = 30;
/** White as a screen shows it (D65). */
const WHITE = [0.95047, 1, 1.08883] as const;

/** A colour as the eye sees it: lightness, green to red, blue to yellow (CIE Lab). */
function labOf(hex: string): [number, number, number] {
  const [r = 0, g = 0, b = 0] = channels(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const xyz = [0.4124564 * r + 0.3575761 * g + 0.1804375 * b, 0.2126729 * r + 0.7151522 * g + 0.072175 * b, 0.0193339 * r + 0.119192 * g + 0.9503041 * b];
  const [x = 0, y = 0, z = 0] = xyz.map((value, i) => {
    const share = value / (WHITE[i] ?? 1);
    return share > 216 / 24389 ? Math.cbrt(share) : ((24389 / 27) * share + 16) / 116;
  });
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** How far apart two colours look (CIE Lab). */
export function distance(a: string, b: string): number {
  const [from, to] = [labOf(a), labOf(b)];
  return Math.hypot(from[0] - to[0], from[1] - to[1], from[2] - to[2]);
}

/** The line around land of several colours: the first ring that stands out from all of them, else the one that does most. */
export function ringAround(grounds: readonly string[]): string {
  const different = [...new Set(grounds)];
  const reach = (ring: string) => Math.min(...different.map((ground) => distance(ring, ground)));
  return RINGS.find((ring) => reach(ring) >= APART) ?? [...RINGS].sort((a, b) => reach(b) - reach(a))[0] ?? RINGS[0];
}
/** The line around what is selected on land of this colour. */
export const ringOn = (ground: string): string => ringAround([ground]);

/** `band` is the ribbon behind the frame, `trim` the thin line inside the frame, `text` stands out from both. */
export interface CardColors { frame: string; band: string; trim: string; text: string }

export function cardColors(style: SymbolStyle, relation: Relation): CardColors {
  const frame = relation === 'other' ? style.neutralColor : colorOf(style, relation);
  const isLight = lightnessOf(frame) > 0.6;
  return { frame, band: mix(frame, '#000000', isLight ? 0.2 : 0.35), trim: mix(frame, '#ffffff', 0.55), text: isLight ? style.ink : '#ffffff' };
}
