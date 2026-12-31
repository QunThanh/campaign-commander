import type { World } from './rules.ts';
import type { Faction, GameState } from './state.ts';

// Whoever begins something with another country pays a ticket for it, the player and the computer alike.
// Chieftains and vassals use none and get none: else they could never ask for the end of a war.

const usesTickets = ({ kind, lord }: Faction): boolean => kind === 'major' && lord === null;

export function hasTicket(s: GameState, faction: number): boolean {
  const country = s.factions[faction];
  return country !== undefined && (!usesTickets(country) || country.tickets > 0);
}

/** To be called by whatever begins something, before the other side answers: a refusal costs as much. */
export function spendTicket(s: GameState, faction: number): void {
  const country = s.factions[faction];
  if (country && usesTickets(country)) country.tickets = Math.max(0, country.tickets - 1);
}

/** Turns until everybody gets the next one. */
export function turnsToTicket(w: World, s: GameState): number {
  const { every } = w.bundle.balance.tickets;
  return every - (s.turn % every);
}

/** A new ticket for every lord who obeys nobody and has room for it. Runs right after the turn counter has moved on. */
export function advanceTickets(w: World, s: GameState): void {
  const { every, most } = w.bundle.balance.tickets;
  if (s.turn % every !== 0) return;
  for (const country of s.factions) if (country.alive && usesTickets(country) && country.tickets < most) country.tickets++;
}
