import { dateOf } from './calendar.ts';
import type { Campaign } from './packs/types.ts';
import type { World } from './rules.ts';
import type { GameState } from './state.ts';

/** One month: land as it was at its end, and what the player gained in it. `turn` is its first turn. */
export interface Frame { turn: number; owner: number[]; gained: number[] }

/** How long a turn counts for when a campaign has no calendar. */
const TURNS_PER_MONTH = 3;
const PACE = { busy: 450, quiet: 30 };
const LIMIT = 12_000;

/** A number that is the same for all turns of one month. */
function monthOf({ bundle: { campaign: { calendar } } }: World, s: GameState, turn: number): number {
  if (!calendar) return Math.floor((turn - s.history.since) / TURNS_PER_MONTH);
  const { year, month } = dateOf(calendar, turn);
  return year * 100 + month;
}

/** How the land changed hands, month by month. The first frame is the land before anything happened. */
export function framesOf(w: World, s: GameState): Frame[] {
  const { since, first, changes } = s.history;
  const frames: Frame[] = [{ turn: since, owner: first, gained: [] }];
  const own = s.player + 1;
  let owner = first;
  for (let start = since; start <= s.turn;) {
    const month = monthOf(w, s, start);
    let end = start + 1;
    while (end <= s.turn && monthOf(w, s, end) === month) end++;
    const before = owner;
    const news = changes.filter(({ turn }) => turn >= start && turn < end);
    // A month without a change keeps the list of the one before, which tells the map that there is nothing to draw.
    const after = news.length > 0 ? [...before] : before;
    for (const change of news) after[change.province] = change.owner;
    owner = after;
    frames.push({ turn: start, owner: after, gained: after.flatMap((one, province) => (one === own && before[province] !== own ? [province] : [])) });
    start = end;
  }
  return frames;
}

/** Milliseconds for every frame: months without a gain hardly stop, and all together stay below the limit. */
export function paceOf(frames: readonly Frame[], limit = LIMIT): number[] {
  const pace = frames.map(({ gained }, i) => (i === 0 || gained.length > 0 ? PACE.busy : PACE.quiet));
  const total = pace.reduce((sum, one) => sum + one, 0);
  return pace.map((one) => (total > limit ? (one * limit) / total : one));
}

/** Of the land the player holds and did not begin with: how much was taken, and how much joined. */
export function tally(s: GameState): { taken: number; joined: number } {
  const { first, changes } = s.history;
  const own = s.player + 1;
  const last = new Map(changes.map(({ province, how }) => [province, how]));
  const held = [...last].filter(([province]) => s.owner[province] === own && first[province] !== own).map(([, how]) => how);
  return { taken: held.filter((how) => how === 'taken').length, joined: held.filter((how) => how === 'joined').length };
}

/**
 * The year in which a game ended beside the one of the sources, `gap` being how many years later it was. Null without a calendar,
 * for a campaign that names no such year, and while the game goes on.
 */
export function againstHistory({ calendar, unification }: Campaign, s: GameState): { first: number; history: number; own: number; gap: number } | null {
  if (!calendar || !unification || !s.outcome) return null;
  const own = dateOf(calendar, s.turn).year;
  return { first: calendar.year, history: unification.year, own, gap: own - unification.year };
}
