import type { Fight } from '../fights.ts';

// All times are ms from the end of the turn.

/** Both sides meet at `shock`, somebody turns to flee at `turns`, and at `over` there is nothing more to see but smoke. */
export const BATTLE = { shock: 450, blows: [450, 640, 830, 1010, 1160], turns: 1250, over: 1800, smoke: 3600 } as const;
/** A stone leaves at `shots` and hits `flight` later; the wall falls with the last one. At `storm` the men run for the gap. */
export const SIEGE = { shots: [60, 170, 520, 640], flight: 380, over: 1900, smoke: 3700, storm: 700 } as const;
export const HITS: readonly number[] = SIEGE.shots.map((shot) => shot + SIEGE.flight);
export const FALL = Math.max(...HITS);
/** Until the cards are where the turn has put them. */
export const SETTLE = 450;

/** Engines fire while others fight. */
export const isStorm = ({ attacker, siege }: Fight): boolean => attacker !== null && siege !== null;
/** When the men of a fight begin to run. */
export const battleStart = (fight: Fight): number => (isStorm(fight) ? SIEGE.storm : 0);
export const watchTime = (fight: Fight): number => (fight.attacker ? battleStart(fight) + BATTLE.over : SIEGE.over);
/** Until the last smoke is gone. */
export const smokeTime = (fight: Fight): number => (fight.attacker ? battleStart(fight) + BATTLE.smoke : SIEGE.smoke);

const clamp = (value: number): number => Math.max(0, Math.min(1, value));
/** How much of the time from `from` to `to` has gone by, 0 to 1. */
export const part = (now: number, from: number, to: number): number => clamp((now - from) / (to - from));
export const slowly = (t: number): number => t * t * (3 - 2 * t);
/** Always the same number from 0 to 1 for the same i, so that a scene needs no memory. */
export const chance = (i: number): number => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
