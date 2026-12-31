import { callProblem, waitOfCall, type CallProblem } from '../core/calls.ts';
import { alliesOf, headOf, helpedBy, otherOf, vassalsOf, warsOf } from '../core/diplomacy.ts';
import type { JoinReason, World } from '../core/rules.ts';
import type { GameState } from '../core/state.ts';

// How strong the two sides of a war are, before it is declared or while it goes on, and who can still be called to it.

export type Role = 'main' | 'vassal' | 'helper' | 'callable';
export interface Member { faction: number; strength: number; role: Role }
/** `sure` is the main country, its vassals and helpers, `maybe` allies who may still join; in points, whole. */
export interface Camp { sure: number; maybe: number; members: Member[] }

const sumOf = (members: readonly Member[], isMeant: (member: Member) => boolean): number => members.reduce((sum, member) => (isMeant(member) ? sum + member.strength : sum), 0);
const campOf = (members: Member[]): Camp => ({ sure: sumOf(members, ({ role }) => role !== 'callable'), maybe: sumOf(members, ({ role }) => role === 'callable'), members });

/**
 * The strengths of both sides of a war of `by` against `on`. `called`: the allies of `by` who are going to be asked.
 * One number for each country, so that nobody learns how many stand behind its walls.
 */
export function oddsOf(w: World, s: GameState, on: number, called: readonly number[], by = s.player): { ours: Camp; theirs: Camp; percent: number } {
  const strengths = w.rules.peace.strengths(w, s);
  const [found] = warsOf(s, headOf(s, by), on);
  const member = (faction: number, role: Role): Member => ({ faction, strength: Math.round(strengths[faction] ?? 0), role });
  /** A country with everybody who follows it wherever it goes. */
  const groupOf = (faction: number, role: Role, follows: Role): Member[] => {
    const head = headOf(s, faction);
    return [member(faction, role), ...[head, ...vassalsOf(s, head)].filter((one) => one !== faction).map((one) => member(one, follows))];
  };
  const sideOf = (main: number, helpers: readonly number[], callable: readonly number[]): Camp => campOf([
    ...groupOf(main, 'main', 'vassal'), ...helpers.flatMap((helper) => groupOf(helper, 'helper', 'vassal')),
    ...callable.filter((one) => !helpers.includes(one)).flatMap((one) => groupOf(one, 'callable', 'callable')),
  ]);

  const [ourHelpers, theirHelpers] = found ? [helpedBy(s, found.war, found.side), helpedBy(s, found.war, otherOf(found.side))] : [[], []];
  const head = headOf(s, on);
  const ours = sideOf(by, ourHelpers, called);
  const theirs = sideOf(on, theirHelpers, alliesOf(s, head).filter((ally) => callProblem(w, s, head, ally, by, true) === null));
  const [mine, foes] = [ours, theirs].map(({ sure, maybe }) => sure + maybe) as [number, number];
  return { ours, theirs, percent: mine + foes > 0 ? Math.round((100 * mine) / (mine + foes)) : 50 };
}

/** An ally or a vassal of the player. `chance` that it joins, or null when it is not asked; `wait`: turns until it can be called again. */
export interface CallRow { faction: number; strength: number; chance: number | null; reasons: { reason: JoinReason; value: number }[]; problem: CallProblem | null; wait: number; isVassal: boolean }

/** Who can be called to a war against `on`, before it is declared or while it goes on. */
export function callRows(w: World, s: GameState, on: number): CallRow[] {
  const { player } = s;
  const strengths = w.rules.peace.strengths(w, s);
  const [found] = warsOf(s, player, on);
  const strengthOf = (faction: number) => Math.round(strengths[faction] ?? 0);
  const allies = alliesOf(s, player).map((faction): CallRow => {
    const problem = callProblem(w, s, player, faction, on, !found);
    const known = problem === null ? w.rules.relations.joinChance(w, s, player, faction, on, found?.side === 1) : null;
    return { faction, strength: strengthOf(faction), chance: known?.chance ?? null, reasons: known?.reasons ?? [], problem, wait: waitOfCall(s, player, faction), isVassal: false };
  });
  const vassals = vassalsOf(s, player).map((faction): CallRow => ({ faction, strength: strengthOf(faction), chance: null, reasons: [], problem: null, wait: 0, isVassal: true }));
  return [...allies, ...vassals];
}
