import { allied, friendly, hostile, lordOf, punishedIn, truceBetween } from './diplomacy.ts';
import { startWar, stakeOf } from './peace.ts';
import { isFriend } from './relations.ts';
import type { World } from './rules.ts';
import { menOf, type Call, type GameState, type Helper, type TurnEvent, type War } from './state.ts';
import { bordersOfGroup, forgive, isPunished } from './tyranny.ts';
import { groupStrengths } from './vassals.ts';

// Others go to war together against a tyrant: one war, the strongest of them in front and all others as its helpers, allies or not.
// It leaves no mark on what anybody thinks of anybody, and nobody else can be called to it.

/** Whether a country could fight a tyrant at the side of others. Whoever fights it already goes on alone. */
const isFree = (s: GameState, one: number, faction: number): boolean =>
  one !== faction && s.factions[one]?.alive === true && s.factions[one]?.kind === 'major' && lordOf(s, one) === null
  && !friendly(s, one, faction) && !truceBetween(s, one, faction) && !hostile(s, one, faction);

/** Neighbours and friends who could, the strongest first. Some of them may be at war with each other. */
function candidates(w: World, s: GameState, faction: number): number[] {
  const around = new Set(bordersOfGroup(w, s, faction));
  const strengths = groupStrengths(w, s);
  const fits = (one: number) => isFree(s, one, faction) && !allied(s, one, faction) && (around.has(one) || isFriend(w, s, one, faction));
  return s.factions.flatMap((_, one) => (fits(one) ? [one] : [])).sort((a, b) => (strengths[b] ?? 0) - (strengths[a] ?? 0) || a - b);
}

/** Of two who fight each other only the one that comes first. */
const agreeing = (s: GameState, list: readonly number[]): number[] =>
  list.reduce<number[]>((together, one) => (together.some((other) => hostile(s, one, other)) ? together : [...together, one]), []);

/** Who would go to war against a tyrant, the strongest first, the player included. */
export const punishersOf = (w: World, s: GameState, faction: number): number[] => agreeing(s, candidates(w, s, faction));

const helperOf = (s: GameState, faction: number): Helper =>
  ({ faction, men: s.corps.reduce((sum, corps) => (corps.faction === faction ? sum + menOf(corps) : sum), 0), lost: 0, against: 0 });

/** Everybody of the computer who can goes to war against a tyrant. The player is asked, and nobody waits for it. Without the computer nothing happens. The caller puts the board in order. */
export function punish(w: World, s: GameState, faction: number): TurnEvent[] {
  const all = candidates(w, s, faction);
  const [leader, ...helpers] = agreeing(s, all.filter((one) => one !== s.player));
  if (leader === undefined) return [];
  const isInvited = all.includes(s.player) && agreeing(s, [leader, ...helpers, s.player]).includes(s.player);
  const war = startWar(w, s, leader, faction);
  war.isPunitive = true;
  war.helpers[0] = helpers.map((one) => helperOf(s, one));
  const events: TurnEvent[] = [{ type: 'punished', faction, leader, helpers }];
  if (!isInvited) return events;
  s.calls.push({ from: leader, on: faction });
  return [...events, { type: 'called', by: leader, to: s.player, on: faction }];
}

/** Looks at everybody at the end of a turn. */
export function punishTyrants(w: World, s: GameState): TurnEvent[] {
  const { tyranny } = w.bundle.balance;
  if (!tyranny) return [];
  return s.factions.flatMap((country, faction) => {
    const isDue = country.alive && country.tyranny >= tyranny.punishedAt && lordOf(s, faction) === null && !isPunished(s, faction);
    return isDue ? punish(w, s, faction) : [];
  });
}

/** The war a call of the player is about, when it is against a tyrant. */
export const punishmentOf = (s: GameState, { from, on }: Call): War | undefined => s.wars.find((war) => punishedIn(war) === on && war.sides[0] === from);

/** Whether a country can still come along. */
export const mayEnlist = (s: GameState, war: War, faction: number): boolean =>
  isFree(s, faction, war.sides[1]) && [war.sides[0], ...war.helpers[0].map((helper) => helper.faction)].every((other) => !hostile(s, faction, other));

/** It fights at their side from now on. The caller puts the board in order. */
export function enlist(s: GameState, war: War, faction: number): TurnEvent[] {
  war.helpers[0].push(helperOf(s, faction));
  return [{ type: 'joinedWar', faction, by: war.sides[0], on: war.sides[1] }];
}

/** The leader of those who punish is about to go: the strongest helper takes its place, with all they have done so far. Without one the war is over. Call it first. Tells who leads now. */
export function succeed(w: World, s: GameState, leaving: number): TurnEvent[] {
  const events: TurnEvent[] = [];
  for (const war of s.wars.filter((one) => one.isPunitive && one.sides[0] === leaving)) {
    const on = war.sides[1];
    s.parleys = s.parleys.filter(({ by, on: other }) => !(by === leaving && other === on) && !(by === on && other === leaving));
    s.peaceOffers = s.peaceOffers.filter(({ from }) => !(on === s.player && from === leaving) && !(leaving === s.player && from === on));
    const strengths = groupStrengths(w, s);
    const [next] = [...war.helpers[0]].sort((a, b) => (strengths[b.faction] ?? 0) - (strengths[a.faction] ?? 0) || a.faction - b.faction);
    if (!next) {
      s.wars = s.wars.filter((one) => one !== war);
      s.calls = s.calls.filter((call) => call.from !== leaving || call.on !== on);
      forgive(w, s, on);
      continue;
    }
    const stake = stakeOf(w, s, next.faction);
    war.sides = [next.faction, on];
    // What it has lost at their side it has lost in this war.
    war.stakes[0] = { ...stake, men: stake.men + next.lost, killed: next.lost };
    war.helpers[0] = war.helpers[0].filter((helper) => helper !== next);
    // What is not credited to a helper belongs to the leader.
    delete war.stakes[1].killedBy[next.faction];
    s.calls = s.calls.map((call) => (call.from === leaving && call.on === on ? { ...call, from: next.faction } : call));
    events.push({ type: 'leads', faction: next.faction, on });
  }
  return events;
}
