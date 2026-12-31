import { useCallback, useMemo, useState } from 'react';
import type { Game } from '../core/game.ts';
import type { GameState } from '../core/state.ts';
import { gatherStops, isFromState, needsAnswer, wantedStops, type OptionalScene, type Stop } from './stops.ts';

/** ms in which a new pop-up takes no key and no click: they were meant for what stood there before. */
export const STOP_GRACE = 600;

export interface Stops {
  current: Stop | null;
  /** "Việc at + 1 trong count" */
  at: number;
  count: number;
  /** False when there is none, or when it has been put aside. */
  isShown: boolean;
  /** What has happened in a turn. Whatever was left of the turn before it is forgotten. */
  show(stops: readonly Stop[]): void;
  /** Something that came up between two turns, after all the rest. */
  add(stops: readonly Stop[]): void;
  /** The current one has been read or answered. */
  next(): void;
  /** The same, and the others wait in the corner. */
  leave(): void;
  putAside(): void;
  reopen(): void;
}

/** `closed`: what is read from the state, but may be left as it is, and was in this turn. */
interface Pile { told: readonly Stop[]; done: number; isAside: boolean; closed: readonly string[] }
const NOTHING: Pile = { told: [], done: 0, isAside: false, closed: [] };
const idOf = ({ turn }: GameState, { scene, other, on }: Stop): string => `${turn}/${scene}/${other}/${on}`;

/** What the player still has to look at, one after the other. Offers, votes and what ends after this turn are read from the state, so they go with their answer and come back after loading. */
export function useStops(game: Game, skipped: readonly OptionalScene[]): Stops {
  const [pile, setPile] = useState<Pile>(NOTHING);
  const { state } = game;
  const left = useMemo(() => (state.outcome ? [] : [...wantedStops(gatherStops(state, []), skipped).filter((stop) => !pile.closed.includes(idOf(state, stop))), ...pile.told]), [pile.closed, pile.told, skipped, state]);
  const current = left[0] ?? null;

  const drop = useCallback((isAside: boolean) => setPile((now) => {
    const closed = current && isFromState(current) && !needsAnswer(current) ? [...now.closed, idOf(state, current)] : now.closed;
    return { told: now.told.filter((stop) => stop !== current), done: now.done + 1, isAside, closed };
  }), [current, state]);
  const add = useCallback((stops: readonly Stop[], isNew: boolean) => {
    const told = stops.filter((stop) => !isFromState(stop));
    setPile((now) => (isNew ? { ...NOTHING, told } : { ...now, told: [...now.told, ...told], isAside: false }));
  }, []);
  return {
    current, at: pile.done, count: pile.done + left.length, isShown: current !== null && !pile.isAside,
    show: useCallback((stops) => add(stops, true), [add]),
    add: useCallback((stops) => add(stops, false), [add]),
    next: useCallback(() => drop(false), [drop]),
    leave: useCallback(() => drop(true), [drop]),
    putAside: useCallback(() => setPile((now) => ({ ...now, isAside: true })), []),
    reopen: useCallback(() => setPile((now) => ({ ...now, isAside: false })), []),
  };
}
