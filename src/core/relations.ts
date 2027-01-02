import { allied, alliesOf, dropHelpers, fightTogether, groupsAtWar, hostile, isHelping, lordOf, truceBetween, warBetween, warsBehind } from './diplomacy.ts';
import type { World } from './rules.ts';
import { random } from './random.ts';
import { hasTicket, spendTicket } from './tickets.ts';
import type { AnnexStop, Effort, GameState, TurnEvent } from './state.ts';

const LIMIT = 100;
export type EffortProblem = 'badTarget' | 'atWar' | 'alreadyAllied' | 'ownVassal' | 'alreadyActing' | 'maxEfforts' | 'noTicket';

/** Two countries share one number, whoever is named first. */
export const pairKey = (a: number, b: number): string => `${Math.min(a, b)}-${Math.max(a, b)}`;
export const pairOf = (key: string): [number, number] => {
  const [a, b] = key.split('-').map(Number);
  return [a ?? 0, b ?? 0];
};

const setOpinion = (w: World, s: GameState, key: string, value: number): void => {
  s.opinions[key] = Math.max(-LIMIT, Math.min(LIMIT, value));
  // Only what differs from the first day is kept.
  if (value === w.bundle.balance.relations.start) delete s.opinions[key];
};

/** How friendly two countries are, from -100 to 100. */
export const opinionOf = (w: World, s: GameState, a: number, b: number): number => s.opinions[pairKey(a, b)] ?? w.bundle.balance.relations.start;
export const changeOpinion = (w: World, s: GameState, a: number, b: number, by: number): void => {
  if (a !== b) setOpinion(w, s, pairKey(a, b), opinionOf(w, s, a, b) + by);
};

/** At war, or as good as that. To punish somebody is nothing personal. */
export function isHated(w: World, s: GameState, a: number, b: number): boolean {
  const war = warBetween(s, a, b);
  return (war !== undefined && !war.isPunitive) || opinionOf(w, s, a, b) <= w.bundle.balance.relations.hatred;
}
export const isFriend = (w: World, s: GameState, a: number, b: number): boolean => !warBetween(s, a, b) && opinionOf(w, s, a, b) >= w.bundle.balance.relations.friend;

/** Every pair of countries that are friends and do not fight each other for any reason. Pairs still as on the first day are only looked at when that makes them friends. */
export function friendlyPairs(w: World, s: GameState): [number, number][] {
  const { start, friend } = w.bundle.balance.relations;
  const all = () => s.factions.flatMap((_, a) => s.factions.slice(a + 1).map((__, i): [number, number] => [a, a + 1 + i]));
  const pairs = start >= friend ? all() : Object.keys(s.opinions).map(pairOf);
  return pairs.filter(([a, b]) => isFriend(w, s, a, b) && !hostile(s, a, b));
}

/** Countries whose land touches the land of a faction. */
export function borderingFactions(w: World, s: GameState, faction: number): number[] {
  const found = new Set<number>();
  s.owner.forEach((owner, province) => {
    if (owner !== faction + 1) return;
    for (const next of w.graph.neighbours[province] ?? []) found.add((s.owner[next] ?? 0) - 1);
  });
  return [...found].filter((other) => other >= 0 && other !== faction).sort((a, b) => a - b);
}

// ---------- Actions that run for some turns ----------

export function effortProblem(w: World, s: GameState, from: number, to: number, kind: Effort['kind']): EffortProblem | null {
  if (from === to || !s.factions[to]?.alive) return 'badTarget';
  if (kind === 'improve' && (warBetween(s, from, to) || isHelping(s, from, to) || isHelping(s, to, from))) return 'atWar';
  if (kind === 'provoke' && allied(s, from, to)) return 'alreadyAllied';
  if (kind === 'provoke' && lordOf(s, to) === from) return 'ownVassal';
  const running = s.efforts.filter((effort) => effort.from === from);
  if (running.some((effort) => effort.to === to)) return 'alreadyActing';
  if (running.length >= w.bundle.balance.relations.maxEfforts) return 'maxEfforts';
  return hasTicket(s, from) ? null : 'noTicket';
}

/** Starts an action when nothing stands in the way. */
export function startEffort(w: World, s: GameState, from: number, to: number, kind: Effort['kind']): EffortProblem | null {
  const problem = effortProblem(w, s, from, to, kind);
  if (problem) return problem;
  spendTicket(s, from);
  s.efforts.push({ from, to, kind, until: s.turn + w.bundle.balance.relations.effortTurns });
  return null;
}

/** Ends actions between two countries, all of them or those of one kind. */
export function stopEfforts(s: GameState, a: number, b: number, kind: Effort['kind']): void {
  s.efforts = s.efforts.filter((effort) => effort.kind !== kind || pairKey(effort.from, effort.to) !== pairKey(a, b));
}

/** One turn of actions and of forgetting. Runs before the turn counter moves on. */
export function advanceRelations(w: World, s: GameState): TurnEvent[] {
  const { improve, provoke, driftTurns, start } = w.bundle.balance.relations;
  for (const { from, to, kind } of s.efforts) changeOpinion(w, s, from, to, kind === 'improve' ? improve : provoke);
  if (s.turn % driftTurns === 0) {
    // Neither do they forget a country they are buying.
    const busy = new Set([...s.efforts.map(({ from, to }) => pairKey(from, to)), ...s.annexations.map(({ by, of }) => pairKey(by, of))]);
    for (const [key, value] of Object.entries(s.opinions)) if (!busy.has(key)) setOpinion(w, s, key, value + Math.sign(start - value));
  }
  const over = s.efforts.filter(({ until }) => until <= s.turn + 1);
  s.efforts = s.efforts.filter((effort) => !over.includes(effort));
  return over.map(({ from, to, kind }) => ({ type: 'effortEnded', by: from, on: to, kind }));
}

// ---------- Buying countries ----------

/** Ends whatever is being paid for a country. The money is lost. */
export function stopAnnexations(s: GameState, of: number, why: AnnexStop): TurnEvent[] {
  const over = s.annexations.filter((one) => one.of === of);
  s.annexations = s.annexations.filter((one) => one.of !== of);
  return over.map(({ by }) => ({ type: 'annexStopped', by, of, why }));
}

/** What a country still has to pay for those it is buying. */
export const owedBy = (s: GameState, faction: number): number => s.annexations.reduce((sum, { by, left, perTurn }) => (by === faction ? sum + left * perTurn : sum), 0);

// ---------- What wars and alliances change ----------

/** Whether a war would have a reason: hatred, or the two already are on the two sides of a war. The war of an ally that was not joined is none. */
export const isJustWar = (w: World, s: GameState, by: number, on: number): boolean =>
  isHated(w, s, by, on) || warsBehind(s, by, on).length > 0;

/** Everybody's view of a new war. Returns whether there was a reason for it. Call it before the war exists. */
export function judgeWar(w: World, s: GameState, by: number, on: number): boolean {
  const numbers = w.bundle.balance.relations;
  const just = isJustWar(w, s, by, on);
  const others = s.factions.flatMap((faction, i) => (faction.alive && i !== by && i !== on ? [i] : []));
  const [friends, haters] = [others.filter((other) => isFriend(w, s, other, on)), others.filter((other) => isHated(w, s, other, on))];
  const neighbours = just ? [] : borderingFactions(w, s, by).filter((other) => other !== on);
  changeOpinion(w, s, by, on, numbers.warTarget);
  for (const other of friends) changeOpinion(w, s, by, other, numbers.warFriends);
  for (const other of haters) changeOpinion(w, s, by, other, numbers.warHaters);
  for (const other of neighbours) changeOpinion(w, s, by, other, numbers.unjustWar);
  return just;
}

export type PactProblem = 'badTarget' | 'atWar' | 'ownVassal' | 'isVassal' | 'alreadyAllied' | 'maxAllies' | 'theyAreFull' | 'tooCold' | 'noTicket';
/** Why a country cannot offer another one an alliance, or null. */
export function pactProblem(w: World, s: GameState, by: number, to: number): PactProblem | null {
  const { relations, maxAllies } = w.bundle.balance;
  if (!s.factions[to]?.alive || to === by) return 'badTarget';
  if (groupsAtWar(s, by, to)) return 'atWar';
  if (lordOf(s, to) === by) return 'ownVassal';
  if (lordOf(s, to) !== null) return 'isVassal';
  if (allied(s, by, to)) return 'alreadyAllied';
  if (alliesOf(s, by).length >= maxAllies) return 'maxAllies';
  if (alliesOf(s, to).length >= maxAllies) return 'theyAreFull';
  if (opinionOf(w, s, by, to) < relations.ally) return 'tooCold';
  return hasTicket(s, by) ? null : 'noTicket';
}

export function ally(w: World, s: GameState, a: number, b: number): void {
  s.alliances.push({ sides: [a, b], until: s.turn + w.bundle.balance.relations.allianceTurns, since: s.turn });
  stopEfforts(s, a, b, 'provoke');
}

/** Asks another country for an alliance, which answers by chance. The caller has checked pactProblem(). */
export function offerPact(w: World, s: GameState, by: number, to: number): boolean {
  spendTicket(s, by);
  const isAccepted = random(s) < w.rules.relations.allianceChance(w, s, by, to).chance;
  if (isAccepted) ally(w, s, by, to);
  return isAccepted;
}

/** What everybody thinks of a country that has let another one down. */
export function blame(w: World, s: GameState, by: number, other: number): void {
  const { allianceBroken, allianceBrokenOthers } = w.bundle.balance.relations;
  s.factions.forEach((faction, i) => {
    if (faction.alive && i !== by) changeOpinion(w, s, by, i, i === other ? allianceBroken : allianceBrokenOthers);
  });
}

/** One side leaves an alliance before its time. Everybody takes note, and the two cannot fight at once. */
export function breakAlliance(w: World, s: GameState, by: number, other: number): TurnEvent {
  s.alliances = s.alliances.filter(({ sides }) => !(sides.includes(by) && sides.includes(other)));
  dropHelpers(s);
  blame(w, s, by, other);
  if (!truceBetween(s, by, other)) s.truces.push({ sides: [by, other], until: s.turn + w.bundle.balance.relations.breakTruce });
  return { type: 'allianceEnded', sides: [by, other], by };
}

/** Alliances that have run their time end by themselves, on good terms, but not while one of the two helps the other in a war. */
export function expireAlliances(w: World, s: GameState): TurnEvent[] {
  for (const pact of s.alliances) if (pact.until <= s.turn && fightTogether(s, ...pact.sides)) pact.until = s.turn + 1;
  const over = s.alliances.filter(({ until }) => until <= s.turn);
  if (over.length === 0) return [];
  s.alliances = s.alliances.filter(({ until }) => until > s.turn);
  return over.map(({ sides }) => {
    changeOpinion(w, s, ...sides, w.bundle.balance.relations.allianceKept);
    return { type: 'allianceEnded', sides, by: null };
  });
}
