import type { Turn } from './battle.ts';
import { countriesAtWar } from './diplomacy.ts';
import { atTaxLevel } from './economy.ts';
import type { TaxLevel } from './packs/types.ts';
import type { World } from './rules.ts';
import { corpsAt, MAX_FACTIONS, menOf, SCAR, type GameState, type TurnEvent } from './state.ts';

const MOST = 100;
/** Kept to two decimals, so that a forecast is not a turn off because of an inexact sum. */
const rounded = (value: number): number => Math.round(value * 100) / 100;

/** How content a province is with an owner who takes it by war. To be asked before it changes hands. */
export function stabilityWhenTaken({ bundle: { balance: { stability } } }: World, s: GameState, province: number): number {
  // Nobody has been beaten for land without an owner.
  if (!s.owner[province]) return MOST;
  const level = s.scars[province] ?? SCAR.none;
  if (level === SCAR.none) return stability.ceded;
  return level === SCAR.stormed ? stability.stormed : stability.fought;
}

/** Forgets what happened in provinces whose owner is at peace. */
export function healScars(s: GameState): void {
  const atWar = countriesAtWar(s);
  s.scars = s.scars.map((level, province) => (atWar.has((s.owner[province] ?? 0) - 1) ? level : SCAR.none));
}

/** What a turn adds to the stability of a province, all in all. Nobody minds being assimilated while it is `paused`. */
export function stabilityStep(w: World, s: GameState, province: number, isPaused = false): number {
  const { tax, guard, foreign, assimilation, boon, debt } = w.rules.stability.change(w, s, province);
  return rounded(tax + guard + foreign + boon + debt + (isPaused ? 0 : assimilation));
}

/** How many men of its owner are missing in a province before they keep order there. */
export function guardMissing({ bundle: { balance: { stability: { guardMen } } } }: World, s: GameState, province: number): number {
  const men = corpsAt(s, province).reduce((sum, corps) => (corps.faction + 1 === s.owner[province] ? sum + menOf(corps) : sum), 0);
  return Math.max(0, guardMen - men);
}

/** Capitals riot, but never break away. */
export const canSecede = (s: GameState, province: number): boolean => s.factions[(s.owner[province] ?? 0) - 1]?.capital !== province;

/** Whether one more country fits on the map; rebels who are gone make room. */
const hasRoom = ({ factions }: GameState): boolean => factions.length < MAX_FACTIONS || factions.some(({ isRebel, alive }) => isRebel && !alive);

/** Whether a province could found a country now. */
export const mayLeave = (w: World, s: GameState, province: number): boolean => w.bundle.campaign.rebels !== null && canSecede(s, province) && hasRoom(s);

/** Turns until each happens if nothing changes, or null when it never does. A riot that is on already is not to come. */
export function forecast(w: World, s: GameState, province: number): { riot: number | null; secession: number | null } {
  const now = s.stability[province] ?? MOST;
  const step = stabilityStep(w, s, province);
  const turnsTo = (value: number) => (step < 0 && now > value ? Math.ceil(rounded(now - value) / -step) : null);
  return { riot: turnsTo(w.bundle.balance.stability.riotAt), secession: mayLeave(w, s, province) ? turnsTo(0) : null };
}

/** How many provinces of a country would become less content every turn at a level of taxes. */
export function losingStability(w: World, s: GameState, faction: number, level: TaxLevel): number {
  const then = atTaxLevel(s, faction, level);
  return s.owner.filter((owner, province) => owner === faction + 1 && stabilityStep(w, then, province) < 0).length;
}

/** One more turn for the mood of every province. Returns those that have had enough and break away. */
export function advanceStability({ w, s, events, paused }: Turn): number[] {
  const { isRioting } = w.rules.stability;
  return s.owner.flatMap((owner, province) => {
    const step = stabilityStep(w, s, province, paused.has(owner - 1));
    const wasRioting = isRioting(w, s, province);
    const now = Math.min(MOST, Math.max(0, rounded((s.stability[province] ?? MOST) + step)));
    s.stability[province] = now;
    const riots = isRioting(w, s, province);
    if (riots !== wasRioting) events.push({ type: riots ? 'riot' : 'calmed', province });
    return riots && now === 0 && canSecede(s, province) ? [province] : [];
  });
}

/** Tells the player what is about to happen in its provinces, all of them at once. */
export function warnOfUnrest(w: World, s: GameState): TurnEvent[] {
  const { warnTurns } = w.bundle.balance.stability;
  const own = s.owner.flatMap((owner, province) => (owner === s.player + 1 ? [{ province, ...forecast(w, s, province) }] : []));
  return (['riot', 'secession'] as const).flatMap((to) => {
    const provinces = own.filter((one) => one[to] !== null && one[to] <= warnTurns).map(({ province }) => province);
    return provinces.length > 0 ? [{ type: 'unrest' as const, provinces, to }] : [];
  });
}
