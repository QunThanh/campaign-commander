import { allied, alliesOf, friendly, headOf, hostile, lordOf, punishedIn, truceBetween, warsOf, type Side } from './diplomacy.ts';
import { forgetDeals, settle } from './peace.ts';
import { enlist, mayEnlist, punishmentOf } from './punish.ts';
import { random } from './random.ts';
import { changeOpinion } from './relations.ts';
import type { World } from './rules.ts';
import { menOf, type Call, type GameState, type TurnEvent, type War } from './state.ts';

// Allies fight only when they are called and willing. It is the head of a group who calls, also for the war of its vassal, and it calls allies of its own.

export type CallProblem = 'notAtWar' | 'notAllied' | 'alreadyIn' | 'alliedWithThem' | 'truce' | 'tooSoon' | 'punitive';

/** The war a country can call others to, and its side in it: one of its own or of its vassals against `on`. */
const warFor = (s: GameState, by: number, on: number): { war: War; side: Side } | undefined => warsOf(s, by, on)[0];

/** Turns until `to` may be called again, 0 when now. */
export const waitOfCall = (s: GameState, by: number, to: number): number =>
  s.refusals.reduce((most, { sides, until, isCall }) => (isCall && sides[0] === by && sides[1] === to ? Math.max(most, until - s.turn) : most), 0);

function problemOf(s: GameState, by: number, to: number, on: number, isPlanned: boolean): CallProblem | null {
  const found = warFor(s, by, on);
  if (!isPlanned && !found) return 'notAtWar';
  // Both sides of it are as they were when it began.
  if (found && punishedIn(found.war) !== null) return 'punitive';
  if (!s.factions[to]?.alive || lordOf(s, to) !== null || !allied(s, by, to)) return 'notAllied';
  if (hostile(s, to, on)) return 'alreadyIn';
  if (friendly(s, to, on)) return 'alliedWithThem';
  if (truceBetween(s, to, on)) return 'truce';
  return waitOfCall(s, by, to) > 0 ? 'tooSoon' : null;
}

/** Why a country cannot call another one to a war against `on`, or null. `isPlanned`: before that war is declared. */
export const callProblem = (_w: World, s: GameState, by: number, to: number, on: number, isPlanned = false): CallProblem | null => problemOf(s, by, to, on, isPlanned);
/** Calls the player can still answer: one that has lost its reason is not among them. */
export const openCalls = (s: GameState): Call[] => s.calls.filter((call) => {
  const war = punishmentOf(s, call);
  return war ? mayEnlist(s, war, s.player) : problemOf(s, call.from, s.player, call.on, false) === null;
});

/** An ally that is going to be called, and how likely it is to say yes. */
interface Invitation { to: number; chance: number }

/** Asks nobody yet: a new war changes what everybody thinks, and the chances are those the player has seen before it. */
export function inviteAllies(w: World, s: GameState, by: number, on: number, allies: readonly number[], isAttacked: boolean, isPlanned = false): Invitation[] {
  return [...new Set(allies)].filter((to) => callProblem(w, s, by, to, on, isPlanned) === null).map((to) => ({ to, chance: w.rules.relations.joinChance(w, s, by, to, on, isAttacked).chance }));
}

/** `faction` fights against `on` from now on, beside `by`. */
export function join(w: World, s: GameState, faction: number, by: number, on: number): TurnEvent[] {
  const found = warFor(s, by, on);
  if (!found) return [];
  const men = s.corps.reduce((sum, corps) => (corps.faction === faction ? sum + menOf(corps) : sum), 0);
  found.war.helpers[found.side].push({ faction, men, lost: 0, against: 0 });
  changeOpinion(w, s, faction, on, w.bundle.balance.calls.joined);
  const events = forgetDeals(s, faction, on);
  settle(w, s);
  return [{ type: 'joinedWar', faction, by, on }, ...events];
}

function refuse(w: World, s: GameState, faction: number, by: number, on: number): TurnEvent[] {
  const { refused, retry } = w.bundle.balance.calls;
  changeOpinion(w, s, faction, by, refused);
  s.refusals.push({ sides: [by, faction], until: s.turn + retry, isCall: true });
  return [{ type: 'callRefused', faction, by, on }];
}

/** Sends the invitations. The computer answers at once; the player finds the call in `calls`. */
export function sendCalls(w: World, s: GameState, by: number, on: number, invitations: readonly Invitation[]): TurnEvent[] {
  return invitations.flatMap(({ to, chance }): TurnEvent[] => {
    // Whoever has just joined may have changed what the next one can do.
    if (callProblem(w, s, by, to, on) !== null) return [];
    if (to !== s.player) return random(s) < chance ? join(w, s, to, by, on) : refuse(w, s, to, by, on);
    if (s.calls.some((call) => call.from === by && call.on === on)) return [];
    s.calls.push({ from: by, on });
    return [{ type: 'called', by, to, on }];
  });
}

/** Calls allies to a war that goes on. Those who cannot be called are left out. */
export function callAllies(w: World, s: GameState, by: number, on: number, allies: readonly number[]): TurnEvent[] {
  const found = warFor(s, by, on);
  return found ? sendCalls(w, s, by, on, inviteAllies(w, s, by, on, allies, found.side === 1)) : [];
}

/** A country of the computer has a new war against `on`, or one of its vassals has, and calls everybody it can. */
export function callEverybody(w: World, s: GameState, faction: number, on: number): TurnEvent[] {
  const by = headOf(s, faction);
  return by === s.player ? [] : callAllies(w, s, by, on, alliesOf(s, by));
}

/** The answer of the player. A call that has lost its reason is forgotten without a price. */
export function answerCall(w: World, s: GameState, from: number, on: number, accept: boolean): TurnEvent[] {
  const isOpen = openCalls(s).some((call) => call.from === from && call.on === on);
  s.calls = s.calls.filter((call) => call.from !== from || call.on !== on);
  if (!isOpen) return [];
  const punishment = punishmentOf(s, { from, on });
  if (punishment) {
    // Nobody owes anything to those who punish a tyrant, and its feelings stay as they are.
    const events = accept ? enlist(s, punishment, s.player) : [];
    settle(w, s);
    return events;
  }
  return accept ? join(w, s, s.player, from, on) : refuse(w, s, s.player, from, on);
}
