import type { GameState, TurnEvent } from '../core/state.ts';

// Days that go by on the screen. They belong to the interface alone: the state of a game knows turns only.

export const SPEEDS = [1, 2, 3, 4, 5] as const;
export type Speed = (typeof SPEEDS)[number];
/** At speed 1. */
export const MS_PER_DAY = 1000;

/** `elapsed`: days of this turn that have gone by, may be a fraction, never above `daysPerTurn`. */
export interface Clock { elapsed: number; speed: Speed; isRunning: boolean }

export function tick(clock: Clock, ms: number, daysPerTurn: number): { clock: Clock; isOver: boolean } {
  if (!clock.isRunning) return { clock, isOver: false };
  // Rounded, since many small steps would otherwise add up to just under a day.
  const elapsed = Math.min(daysPerTurn, Math.round((clock.elapsed + (ms * clock.speed) / MS_PER_DAY) * 1e6) / 1e6);
  return { clock: { ...clock, elapsed }, isOver: elapsed >= daysPerTurn };
}

type EventOf<T extends TurnEvent['type']> = Extract<TurnEvent, { type: T }>;
type Before = <T extends TurnEvent['type']>(type: T) => EventOf<T>[];
type Rules = { [T in TurnEvent['type']]?: (event: EventOf<T>, me: number, s: GameState, before: Before) => boolean };

/** Events that stop the time, and when. What goes on from turn to turn stops it only when it begins. */
const RULES: Rules = {
  warDeclared: ({ on }, me) => on === me,
  becameEnemy: () => true,
  allianceEnded: ({ sides }, me) => sides.includes(me),
  ceasefireOffered: ({ to, refused }, me) => to === me && !refused,
  ceasefire: ({ sides }, me) => sides.includes(me),
  peace: ({ loser }, me) => loser === me,
  assault: ({ defender }, me) => defender === me,
  captured: ({ from }, me) => from === me,
  occupied: ({ from }, me) => from === me,
  destroyed: ({ faction }, me) => faction === me,
  orderCancelled: ({ faction }, me) => faction === me,
  indebted: ({ faction, turns }, me) => faction === me && turns === 1,
  bankrupt: ({ faction }, me) => faction === me,
  deserted: ({ faction }, me, _, before) => faction === me && !before('deserted').some((old) => old.faction === me),
  riot: ({ province }, me, s) => s.owner[province] === me + 1,
  seceded: ({ from }, me) => from.includes(me),
  unrest: ({ provinces, to }, _me, _s, before) => {
    const known = new Set(before('unrest').flatMap((old) => (old.to === to ? old.provinces : [])));
    return provinces.some((province) => !known.has(province));
  },
  vassalRestless: ({ lord, vassal }, me, _, before) => lord === me && !before('vassalRestless').some((old) => old.lord === me && old.vassal === vassal),
  vassalLeft: ({ lord, why }, me) => lord === me && why !== 'released',
  annexStopped: ({ by, why }, me) => by === me && why !== 'cancelled',
  gameOver: () => true,
};

/** What happened in a turn that the player has to look at before time goes on. `before`: the events of the turn before it. */
export function stopReasons(s: GameState, events: readonly TurnEvent[], before: readonly TurnEvent[]): TurnEvent[] {
  const earlier: Before = <T extends TurnEvent['type']>(type: T) => before.filter((event): event is EventOf<T> => event.type === type);
  return events.filter((event) => {
    // The compiler cannot pair an event with its own rule.
    const rule = RULES[event.type] as ((event: TurnEvent, me: number, s: GameState, before: Before) => boolean) | undefined;
    return rule?.(event, s.player, s, earlier) ?? false;
  });
}
