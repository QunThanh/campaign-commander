import type { GameState, Stake, War } from './state.ts';

const NOTHING: Stake = { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0 };

const isPair = ([x, y]: readonly [number, number], a: number, b: number): boolean => (x === a && y === b) || (x === b && y === a);

export const warBetween = (s: GameState, a: number, b: number): War | undefined => s.wars.find((war) => isPair(war.sides, a, b));
export const allied = (s: GameState, a: number, b: number): boolean => s.alliances.some(({ sides }) => isPair(sides, a, b));

// ---------- Lords and vassals ----------

/** The country this one obeys, or null. */
export const lordOf = (s: GameState, faction: number): number | null => s.factions[faction]?.lord ?? null;
/** Who speaks for a country: its lord, or itself. A lord and its vassals are one group. */
export const headOf = (s: GameState, faction: number): number => lordOf(s, faction) ?? faction;
export const vassalsOf = (s: GameState, lord: number): number[] => s.factions.flatMap((faction, i) => (faction.lord === lord && faction.alive ? [i] : []));

/** Of one group, or of two whose heads are allied. */
export function friendly(s: GameState, a: number, b: number): boolean {
  const [first, second] = [headOf(s, a), headOf(s, b)];
  return first === second || allied(s, first, second);
}
/** Everybody a country fights together with. */
export const friendsOf = (s: GameState, faction: number): number[] => s.factions.flatMap(({ alive }, i) => (alive && i !== faction && friendly(s, i, faction) ? [i] : []));

const inTruce = (s: GameState, a: number, b: number): boolean => s.truces.some((pact) => pact.until > s.turn && isPair(pact.sides, a, b));
/** A truce with a lord covers its vassals. */
export const truceBetween = (s: GameState, a: number, b: number): boolean => s.truces.length > 0 && (inTruce(s, a, b) || inTruce(s, headOf(s, a), headOf(s, b)));
/** True while `other` does not want to hear from `proposer` again. */
export const recentlyRefused = (s: GameState, proposer: number, other: number): boolean =>
  s.refusals.some(({ sides, until }) => until > s.turn && sides[0] === proposer && sides[1] === other);

/** The same for going on with an alliance or a peace: whoever has refused something else can still be asked for that. */
export const renewalRefused = (s: GameState, proposer: number, other: number): boolean =>
  s.refusals.some(({ sides, until, isRenewal }) => isRenewal === true && until > s.turn && sides[0] === proposer && sides[1] === other);

export const alliesOf = (s: GameState, faction: number): number[] =>
  s.alliances.flatMap(({ sides: [a, b] }) => (a === faction ? [b] : b === faction ? [a] : []));
export const enemiesOf = (s: GameState, faction: number): number[] =>
  s.wars.flatMap(({ sides: [a, b] }) => (a === faction ? [b] : b === faction ? [a] : []));

/** Whether any country of one group is at war with any of the other. */
export const groupsAtWar = (s: GameState, a: number, b: number): boolean =>
  s.wars.some(({ sides: [x, y] }) => isPair([headOf(s, x), headOf(s, y)], headOf(s, a), headOf(s, b)));

/** At war, or of the group of one side of a war or of its ally, with the other side. A truce protects against the wars of others. */
export function hostile(s: GameState, a: number, b: number): boolean {
  if (a === b || s.wars.length === 0) return false;
  if (warBetween(s, a, b)) return true;
  if (friendly(s, a, b) || truceBetween(s, a, b)) return false;
  const [first, second] = [headOf(s, a), headOf(s, b)];
  // Whether a war between x and y is one of the first country, or of its ally, against the second, or the other way round.
  const isTheirs = (x: number, y: number) => (y === second && (x === first || allied(s, x, first))) || (x === first && allied(s, y, second));
  return s.wars.some(({ sides }) => {
    const [x, y] = [headOf(s, sides[0]), headOf(s, sides[1])];
    return isTheirs(x, y) || isTheirs(y, x);
  });
}

/** Every country that has a war to fight: one of its own, of its lord or vassals, or of an ally. A vassal is in the wars of its group even if it has a truce of its own. */
export function countriesAtWar(s: GameState): Set<number> {
  const heads = new Set<number>();
  for (const { sides } of s.wars) {
    const [x, y] = [headOf(s, sides[0]), headOf(s, sides[1])];
    for (const [side, foe] of [[x, y], [y, x]] as const) {
      heads.add(side);
      for (const ally of alliesOf(s, side)) if (hostile(s, ally, foe)) heads.add(ally);
    }
  }
  return new Set(s.factions.flatMap(({ alive }, i) => (alive && heads.has(headOf(s, i)) ? [i] : [])));
}

/** The wars that make `b` an enemy of `a`: whose side of each `a` is on, and whose `b`. Empty when they are no enemies. */
export function warsBehind(s: GameState, a: number, b: number): { ours: number; theirs: number }[] {
  if (!hostile(s, a, b)) return [];
  if (warBetween(s, a, b)) return [{ ours: a, theirs: b }];
  const isOn = (one: number, side: number) => one === side || friendly(s, one, side);
  // One step along alliances only, as in hostile().
  const isBehind = (ours: number, theirs: number) => isOn(ours, a) && isOn(theirs, b) && (headOf(s, ours) === headOf(s, a) || headOf(s, theirs) === headOf(s, b));
  return s.wars.flatMap(({ sides: [x, y] }) => {
    if (isBehind(x, y)) return [{ ours: x, theirs: y }];
    return isBehind(y, x) ? [{ ours: y, theirs: x }] : [];
  });
}

/** Who gets the land and the points when `faction` beats `enemy`: itself when at war, else whoever of its group or of an allied one is. */
export function principalOf(s: GameState, faction: number, enemy: number): number {
  if (warBetween(s, faction, enemy)) return faction;
  const head = headOf(s, faction);
  const group = [head, ...alliesOf(s, head)].flatMap((lord) => [lord, ...vassalsOf(s, lord)]);
  return group.find((one) => warBetween(s, one, enemy)) ?? faction;
}

/** Whom a country would have to fight as well if it declared war on `on`. */
export function drawnIn(s: GameState, by: number, on: number): number[] {
  const war: War = { sides: [by, on], since: s.turn, stakes: [NOTHING, NOTHING] };
  const after = { ...s, wars: [...s.wars, war] };
  return s.factions.flatMap(({ alive }, i) => (alive && i !== on && hostile(after, by, i) && !hostile(s, by, i) ? [i] : []));
}

/** Whom a lord would have to fight if a country became its vassal, some of them only after a truce. A war between the two is over then. */
export function foesGained(s: GameState, lord: number, vassal: number): number[] {
  const factions = s.factions.map((faction, i) => (i === vassal ? { ...faction, lord } : faction.lord === vassal ? { ...faction, lord: null } : faction));
  const before = { ...s, truces: [] };
  const after = { ...before, factions, alliances: s.alliances.filter(({ sides }) => !sides.includes(vassal)), wars: s.wars.filter(({ sides }) => !isPair(sides, lord, vassal)) };
  return s.factions.flatMap(({ alive }, i) => (alive && i !== vassal && hostile(after, lord, i) && !hostile(before, lord, i) ? [i] : []));
}

/** Counts men that `victim` lost to `by` in the war that made them enemies. */
export function recordKilled(s: GameState, victim: number, by: number, men: number): void {
  const war = warBetween(s, victim, principalOf(s, by, victim));
  if (!war) return;
  war.stakes[war.sides[0] === victim ? 0 : 1].killed += men;
}

/** What a country is to the player. */
export type Relation = 'self' | 'ally' | 'enemy' | 'other';
export function relationOf(s: GameState, faction: number): Relation {
  if (faction === s.player) return 'self';
  if (friendly(s, s.player, faction)) return 'ally';
  return hostile(s, s.player, faction) ? 'enemy' : 'other';
}
