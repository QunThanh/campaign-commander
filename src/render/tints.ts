import { opinionOf } from '../core/relations.ts';
import type { World } from '../core/rules.ts';
import type { GameState } from '../core/state.ts';
import { mix } from './colors.ts';

export const MAP_MODES = ['countries', 'relations', 'recruits', 'stability'] as const;
export type MapMode = (typeof MAP_MODES)[number];

/** `neutral` is land the player may know nothing about. */
export const TINTS = { hatred: '#c8452f', middle: '#efe3a0', friendship: '#3f9a4a', few: '#c9ccce', many: '#1d4f91', neutral: '#a9a595' } as const;
/** Friendliness from here down is cool, though it is no hatred yet. */
const COOL = -15;
const MOST = 100;

/** From red (0) over yellow to green (1). */
function moodAt(share: number): string {
  if (share <= 0.5) return mix(TINTS.hatred, TINTS.middle, Math.max(0, share) * 2);
  return mix(TINTS.middle, TINTS.friendship, Math.min(1, share) * 2 - 1);
}
const STEPS = [0, 0.25, 0.5, 0.75, 1].map(moodAt);

/** All the player may know of the feelings two other countries have: one of five steps. */
function stepOf({ bundle: { balance: { relations } } }: World, points: number): string {
  const step = points <= relations.hatred ? 0 : points <= COOL ? 1 : points < relations.friend ? 2 : points < relations.ally ? 3 : 4;
  return STEPS[step] ?? TINTS.neutral;
}

function relationTints(w: World, s: GameState, viewed: number): string[] {
  const colors = s.factions.map(({ color }, faction) => {
    if (faction === viewed) return color;
    const points = opinionOf(w, s, viewed, faction);
    return viewed === s.player ? moodAt((points + MOST) / (2 * MOST)) : stepOf(w, points);
  });
  return s.owner.map((owner) => colors[owner - 1] ?? TINTS.neutral);
}

/** Men who can be called up now, in every province the player owns. */
function recruitTints(w: World, s: GameState): string[] {
  const { rules: { recruit, stability } } = w;
  const counts = s.owner.map((owner, province) => {
    if (owner !== s.player + 1) return null;
    return recruit.isOpen(w, s, province) && !stability.isRioting(w, s, province) ? recruit.available(w, s, province) : 0;
  });
  const most = counts.reduce<number>((max, count) => Math.max(max, count ?? 0), 1);
  return counts.map((count) => (count === null ? TINTS.neutral : mix(TINTS.few, TINTS.many, count / most)));
}

function stabilityTints({ bundle: { balance: { stability: { riotAt } } } }: World, s: GameState): string[] {
  return s.owner.map((owner, province) => (owner === s.player + 1 ? moodAt(((s.stability[province] ?? MOST) - riotAt) / Math.max(1, MOST - riotAt)) : TINTS.neutral));
}

/** A colour for every province, or null for the map of countries. It holds nothing the player may not know. */
export function tintsOf(world: World, state: GameState, mode: MapMode, viewed: number): readonly string[] | null {
  if (mode === 'relations') return relationTints(world, state, viewed);
  if (mode === 'recruits') return recruitTints(world, state);
  return mode === 'stability' ? stabilityTints(world, state) : null;
}

/** The colours from least to most, for the strip that explains them. */
export function legendOf(mode: MapMode, isOwn: boolean): readonly string[] {
  if (mode === 'countries') return [];
  if (mode === 'recruits') return [TINTS.few, TINTS.many];
  return mode === 'relations' && !isOwn ? STEPS : [TINTS.hatred, TINTS.middle, TINTS.friendship];
}
