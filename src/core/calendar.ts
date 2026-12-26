import type { Calendar } from './packs/types.ts';

export interface GameDate { year: number; month: number; day: number }

export const DAYS_PER_MONTH = 30;
export const MONTHS_PER_YEAR = 12;

/** Days from the first of January of year 0, with the months of the game, which are all equally long. */
const daysAt = ({ year, month, day, daysPerTurn }: Calendar, turn: number, within: number): number =>
  (year * MONTHS_PER_YEAR + month - 1) * DAYS_PER_MONTH + day - 1 + (turn - 1) * daysPerTurn + within;

/** The date of a turn. `day` counts from 0 within the turn; a clock on the screen may run through it later. */
export function dateOf(calendar: Calendar, turn: number, day = 0): GameDate {
  const days = daysAt(calendar, turn, day);
  const months = Math.floor(days / DAYS_PER_MONTH);
  return { year: Math.floor(months / MONTHS_PER_YEAR), month: (months % MONTHS_PER_YEAR) + 1, day: (days % DAYS_PER_MONTH) + 1 };
}
