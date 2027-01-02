import type { GameState, Helper, War } from './state.ts';

export const isPair = ([x, y]: readonly [number, number], a: number, b: number): boolean => (x === a && y === b) || (x === b && y === a);

export const warBetween = (s: GameState, a: number, b: number): War | undefined => s.wars.find((war) => isPair(war.sides, a, b));
export const allied = (s: GameState, a: number, b: number): boolean => s.alliances.some(({ sides }) => isPair(sides, a, b));

// ---------- Lords and vassals ----------

/** The country this one obeys, or null. */
export const lordOf = (s: GameState, faction: number): number | null => s.factions[faction]?.lord ?? null;
/** Who speaks for a country: its lord, or itself. A lord and its vassals are one group. */
export const headOf = (s: GameState, faction: number): number => lordOf(s, faction) ?? faction;
export const vassalsOf = (s: GameState, lord: number): number[] => s.factions.flatMap((faction, i) => (faction.lord === lord && faction.alive ? [i] : []));

/** Whether a group is among those who punish somebody in this war. */
const punishesIn = (s: GameState, war: War, head: number): boolean => headOf(s, war.sides[0]) === head || war.helpers[0].some(({ faction }) => faction === head);
/** Whether two heads of groups punish the same country. Asked very often, and there is hardly ever such a war. */
const punishTogether = (s: GameState, a: number, b: number): boolean => s.wars.some((war) => war.isPunitive === true && punishesIn(s, war, a) && punishesIn(s, war, b));

/** Of one group, or of two whose heads are allied. Those who only punish somebody together are not. */
export function bound(s: GameState, a: number, b: number): boolean {
  const [first, second] = [headOf(s, a), headOf(s, b)];
  return first === second || allied(s, first, second);
}
/** Of one side: bound to each other, or punishing somebody together. */
export const friendly = (s: GameState, a: number, b: number): boolean => bound(s, a, b) || punishTogether(s, headOf(s, a), headOf(s, b));
/** Everybody a country fights together with. */
export const friendsOf = (s: GameState, faction: number): number[] => s.factions.flatMap(({ alive }, i) => (alive && i !== faction && friendly(s, i, faction) ? [i] : []));

const inTruce = (s: GameState, a: number, b: number): boolean => s.truces.some((pact) => pact.until > s.turn && isPair(pact.sides, a, b));
/** A truce with a lord covers its vassals. */
export const truceBetween = (s: GameState, a: number, b: number): boolean => s.truces.length > 0 && (inTruce(s, a, b) || inTruce(s, headOf(s, a), headOf(s, b)));
/** True while `other` does not want to hear from `proposer` again. Calls to a war are counted by themselves (`waitOfCall`). */
export const recentlyRefused = (s: GameState, proposer: number, other: number): boolean =>
  s.refusals.some(({ sides, until, isCall }) => !isCall && until > s.turn && sides[0] === proposer && sides[1] === other);

/** The same for going on with an alliance or a peace: whoever has refused something else can still be asked for that. */
export const renewalRefused = (s: GameState, proposer: number, other: number): boolean =>
  s.refusals.some(({ sides, until, isRenewal }) => isRenewal === true && until > s.turn && sides[0] === proposer && sides[1] === other);

export const alliesOf = (s: GameState, faction: number): number[] =>
  s.alliances.flatMap(({ sides: [a, b] }) => (a === faction ? [b] : b === faction ? [a] : []));
export const enemiesOf = (s: GameState, faction: number): number[] =>
  s.wars.flatMap(({ sides: [a, b] }) => (a === faction ? [b] : b === faction ? [a] : []));

// ---------- Sides of a war ----------

const SIDES = [0, 1] as const;
export type Side = (typeof SIDES)[number];
export const otherOf = (side: Side): Side => (side === 0 ? 1 : 0);
/** The side of one of the two main countries. */
export const sideOfMain = (war: War, main: number): Side => (war.sides[0] === main ? 0 : 1);

/** Whom a war punishes, or null when it is like any other. It is always the second side. */
export const punishedIn = (war: War): number | null => (war.isPunitive ? war.sides[1] : null);

/** Factions of those who help a side, without the main country and without vassals. */
export const helpedBy = (_s: GameState, war: War, side: Side): number[] => war.helpers[side].map(({ faction }) => faction);

/** On which side of a war a country fights, or null. It goes by groups: a vassal is where its lord is. */
export function sideOf(s: GameState, war: War, faction: number): Side | null {
  const head = headOf(s, faction);
  return SIDES.find((side) => headOf(s, war.sides[side]) === head) ?? SIDES.find((side) => war.helpers[side].some((helper) => helper.faction === head)) ?? null;
}

/** The wars of a group against `on`, a main country, with the side of the group: those of its head first. */
export function warsOf(s: GameState, head: number, on: number): { war: War; side: Side }[] {
  const found = s.wars.flatMap((war) => SIDES.flatMap((side) => (war.sides[otherOf(side)] === on && headOf(s, war.sides[side]) === head ? [{ war, side }] : [])));
  return found.sort((a, b) => Number(b.war.sides[b.side] === head) - Number(a.war.sides[a.side] === head));
}

/** Whether two countries are on the two sides of a war, whatever else is between them. */
function areOpposed(s: GameState, war: War, a: number, b: number): boolean {
  const [first, second] = [sideOf(s, war, a), sideOf(s, war, b)];
  return first !== null && second !== null && first !== second;
}

/** Whether one of two countries is punished and the other, or its lord, among those who do it. */
export const punishmentBetween = (s: GameState, a: number, b: number): boolean => s.wars.some((war) => war.isPunitive === true && areOpposed(s, war, a, b));

/** Whether any country of one group fights against any of the other. */
export const groupsAtWar = (s: GameState, a: number, b: number): boolean => s.wars.some((war) => areOpposed(s, war, a, b));

/** At war, or on the other side of a war as somebody's vassal or helper. A truce protects against the wars of others. */
export function hostile(s: GameState, a: number, b: number): boolean {
  if (a === b || s.wars.length === 0) return false;
  if (warBetween(s, a, b)) return true;
  if (friendly(s, a, b) || truceBetween(s, a, b)) return false;
  return groupsAtWar(s, a, b);
}

/** Every country that has a war to fight: one of its own, of its lord or vassals, or one it helps in. A vassal is in the wars of its group even if it has a truce of its own. */
export function countriesAtWar(s: GameState): Set<number> {
  const heads = new Set<number>();
  for (const war of s.wars) for (const side of SIDES) {
    heads.add(headOf(s, war.sides[side]));
    const foes = [war.sides[otherOf(side)], ...helpedBy(s, war, otherOf(side))];
    for (const helper of helpedBy(s, war, side)) if (foes.some((foe) => hostile(s, helper, foe))) heads.add(helper);
  }
  return new Set(s.factions.flatMap(({ alive }, i) => (alive && heads.has(headOf(s, i)) ? [i] : [])));
}

/** The main countries and the helpers of every war, without their vassals. */
export const fightersOf = (s: GameState): Set<number> => new Set(s.wars.flatMap(({ sides, helpers }) => [...sides, ...helpers.flat().map(({ faction }) => faction)]));

/** The same for one country. */
export const isFighting = (s: GameState, faction: number): boolean =>
  s.wars.some(({ sides, helpers }) => sides.includes(faction) || helpers.some((list) => list.some((helper) => helper.faction === faction)));

/** Whether one of two countries helps the other in a war: their alliance does not run out then. */
export const fightTogether = (s: GameState, a: number, b: number): boolean =>
  s.wars.some((war) => SIDES.some((side) => {
    const head = headOf(s, war.sides[side]);
    return (head === a || head === b) && helpedBy(s, war, side).includes(head === a ? b : a);
  }));

/** Takes the men a helper has killed out of a war, as if nobody had killed them, and tells how many they were. */
export function takeCredit(war: War, side: Side, helper: number): number {
  const stake = war.stakes[otherOf(side)];
  const men = stake.killedBy[helper] ?? 0;
  stake.killed -= men;
  delete stake.killedBy[helper];
  return men;
}

/** What a helper has done so far goes to its new lord when that one fights on the same side, else it is lost. */
function settleCredit(s: GameState, war: War, side: Side, { faction, men, lost }: Helper): void {
  const [head, stake] = [headOf(s, faction), war.stakes[otherOf(side)]];
  const lord = head === faction ? undefined : war.helpers[side].find((helper) => helper.faction === head);
  const killed = takeCredit(war, side, faction);
  const isMain = headOf(s, war.sides[side]) === head;
  if (isMain || lord) stake.killed += killed;
  if (!lord || isMain) return;
  stake.killedBy[head] = (stake.killedBy[head] ?? 0) + killed;
  lord.men += men;
  lord.lost += lost;
}

/** Looks at every helper again: whoever is gone, obeys somebody, is no longer an ally of the side it helps, unless they punish somebody together, or has become a friend of the other side or made peace with it helps no more. */
export function dropHelpers(s: GameState): void {
  for (const war of s.wars) for (const side of SIDES) {
    const [ours, theirs] = [headOf(s, war.sides[side]), headOf(s, war.sides[otherOf(side)])];
    const stays = ({ faction }: Helper) => s.factions[faction]?.alive === true && lordOf(s, faction) === null && (war.isPunitive === true || allied(s, faction, ours)) && !friendly(s, faction, theirs) && !truceBetween(s, faction, war.sides[otherOf(side)]);
    const gone = war.helpers[side].filter((helper) => !stays(helper));
    if (gone.length === 0) continue;
    war.helpers[side] = war.helpers[side].filter(stays);
    for (const helper of gone) settleCredit(s, war, side, helper);
  }
}

/** The wars that make `b` an enemy of `a`: whose side of each `a` is on, and whose `b`. Empty when they are no enemies. */
export function warsBehind(s: GameState, a: number, b: number): { ours: number; theirs: number }[] {
  if (!hostile(s, a, b)) return [];
  if (warBetween(s, a, b)) return [{ ours: a, theirs: b }];
  return s.wars.filter((war) => areOpposed(s, war, a, b)).map((war) => {
    const side = sideOf(s, war, a) ?? 0;
    return { ours: war.sides[side], theirs: war.sides[otherOf(side)] };
  });
}

/** Whether a country itself fights against `on` in the war of somebody else. */
export const isHelping = (s: GameState, faction: number, on: number): boolean =>
  s.wars.some(({ sides, helpers }) => SIDES.some((side) => sides[otherOf(side)] === on && helpers[side].some((helper) => helper.faction === faction)));

/** Who gets the land and the points when `faction` beats `enemy`: itself when at war, else whoever of its group is, or the country it helps. */
export function principalOf(s: GameState, faction: number, enemy: number): number {
  if (warBetween(s, faction, enemy)) return faction;
  const head = headOf(s, faction);
  if (warBetween(s, head, enemy) || isHelping(s, head, enemy)) return head;
  return vassalsOf(s, head).find((one) => warBetween(s, one, enemy)) ?? faction;
}

/** Whom a lord would have to fight if a country became its vassal, some of them only after a truce. A war between the two is over then, and the vassal helps nobody any more. */
export function foesGained(s: GameState, lord: number, vassal: number): number[] {
  const factions = s.factions.map((faction, i) => (i === vassal ? { ...faction, lord } : faction.lord === vassal ? { ...faction, lord: null } : faction));
  const before = { ...s, truces: [] };
  // Whoever obeys leads no punishment any more: another goes on with it, and helps nobody by that.
  const wars = structuredClone(s.wars.filter((war) => !isPair(war.sides, lord, vassal) && !(war.isPunitive && war.sides[0] === vassal)));
  const after = { ...before, factions, alliances: s.alliances.filter(({ sides }) => !sides.includes(vassal)), wars };
  dropHelpers(after);
  return s.factions.flatMap(({ alive }, i) => (alive && i !== vassal && hostile(after, lord, i) && !hostile(before, lord, i) ? [i] : []));
}

/** Counts men that `victim` lost to `by`: for whoever is credited in the war that made them enemies, and as losses of a helper. */
export function recordKilled(s: GameState, victim: number, by: number, men: number): void {
  for (const war of s.wars) for (const side of SIDES) {
    const helper = war.helpers[side].find(({ faction }) => faction === victim);
    if (helper && sideOf(s, war, by) === otherOf(side)) helper.lost += men;
  }
  const credited = principalOf(s, by, victim);
  const own = warBetween(s, victim, credited);
  const war = own ?? s.wars.find(({ sides, helpers }) => SIDES.some((side) => sides[side] === victim && helpers[otherOf(side)].some(({ faction }) => faction === credited)));
  if (!war) return;
  const stake = war.stakes[war.sides[0] === victim ? 0 : 1];
  stake.killed += men;
  if (!own) stake.killedBy[credited] = (stake.killedBy[credited] ?? 0) + men;
}

/** What a country is to the player. */
export type Relation = 'self' | 'ally' | 'enemy' | 'other';
export function relationOf(s: GameState, faction: number): Relation {
  if (faction === s.player) return 'self';
  if (friendly(s, s.player, faction)) return 'ally';
  return hostile(s, s.player, faction) ? 'enemy' : 'other';
}
