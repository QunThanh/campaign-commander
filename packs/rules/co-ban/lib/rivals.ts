import { callProblem } from '../../../../src/core/calls.ts';
import { alliesOf, countriesAtWar, enemiesOf, friendly, headOf, lordOf, truceBetween, vassalsOf } from '../../../../src/core/diplomacy.ts';
import { canDeclareWar, declareWar } from '../../../../src/core/peace.ts';
import { random, randomIndex } from '../../../../src/core/random.ts';
import { borderingFactions, effortProblem, isFriend, isHated, startEffort } from '../../../../src/core/relations.ts';
import type { World } from '../../../../src/core/rules.ts';
import { isSea, type Corps, type Effort, type GameState, type TurnEvent } from '../../../../src/core/state.ts';
import { guards, placeBeside } from './assault.ts';
import { courted, isFreeLord } from './court.ts';

// Whom a lord of the computer makes an enemy, whom a friend, and when it goes to war. A helper of ai.ts, not a rule file: those lie directly in the folder of the pack.

/** A lord makes an enemy of nobody it does not outweigh this many times, and looks for the friendship of whoever outweighs it as much. */
const OUTWEIGHS = 1.3;
/** How many times stronger its men have to be before it goes to war. */
const SURE_TO_WIN = 1.3;

/** Chances of a lord on a given turn: to declare a war it can win, to provoke, to look for a protector, and to befriend somebody for another reason. */
const WAR_CHANCE = 0.1;
const PROVOKE_CHANCE = 0.12;
const PROTECTOR_CHANCE = 0.05;
const IMPROVE_CHANCE = 0.04;

const FIRST_WAR_AFTER = 4;
const MAX_WARS_OF_PLAYER = 2;
/** Tickets a lord keeps for more important things than feelings. */
const KEPT_TICKETS = 1;

// ---------- How strong they are ----------

/** Strength of every country together with its vassals. A vassal has that of its lord's group. */
export function groupStrengths(w: World, s: GameState): number[] {
  const sums = s.factions.map(() => 0);
  w.rules.peace.strengths(w, s).forEach((strength, faction) => {
    const head = headOf(s, faction);
    sums[head] = (sums[head] ?? 0) + strength;
  });
  return s.factions.map((_, faction) => sums[headOf(s, faction)] ?? 0);
}

/** Tells how many times stronger one country is than another as things stand now. */
function scales(w: World, s: GameState): (a: number, b: number) => number {
  const strengths = groupStrengths(w, s);
  return (a, b) => (strengths[a] ?? 0) / Math.max(1, strengths[b] ?? 0);
}

/** The corps of a lord and its vassals. */
function menOfGroup(s: GameState, lord: number): Corps[] {
  const group = new Set([lord, ...vassalsOf(s, lord)]);
  return s.corps.filter(({ faction }) => group.has(faction));
}

/** How many times stronger the men of `by` are than what holds the capital of `on`, if all of both sides met there, but for those who guard the capitals of the attackers. Allies count by how likely they are to come. */
export function armyOdds(w: World, s: GameState, by: number, on: number): number {
  const { combat, relations } = w.rules;
  const capital = s.factions[on]?.capital;
  if (capital === undefined) return 0;
  const staying = guards(s);
  const beside = placeBeside(w, s, capital);
  const attack = (lord: number) => combat.attackPower(w, s, menOfGroup(s, lord).filter((corps) => corps.engines === 0 && !staying.has(corps.id) && !isSea(s, corps.at)).map((corps) => ({ ...corps, at: beside })), capital);
  const defence = (lord: number) => combat.fieldPower(w, s, menOfGroup(s, lord).map((corps) => ({ ...corps, order: { type: 'defend' } })));
  const helped = (lord: number, enemy: number, isAttacked: boolean, power: (ally: number) => number) => alliesOf(s, lord)
    .filter((ally) => callProblem(w, s, lord, ally, enemy, true) === null)
    .reduce((sum, ally) => sum + relations.joinChance(w, s, lord, ally, enemy, isAttacked).chance * power(ally), 0);
  const held = (defence(on) + helped(on, by, true, defence) + combat.militia(w, s, capital)) * combat.fortification(w, s, capital);
  return (attack(by) + helped(by, on, false, attack)) / Math.max(1, held);
}

// ---------- Friends and enemies ----------

/** Those among some neighbours that decide for themselves, the player included. */
const rivalsAmong = (s: GameState, around: readonly number[]): number[] => around.filter((other) => s.factions[other]?.kind === 'major' && lordOf(s, other) === null);

/** The one with the highest value, the first among equals. */
function best(among: readonly number[], valueOf: (one: number) => number): { one: number; value: number } | undefined {
  return among.map((one) => ({ one, value: valueOf(one) })).sort((a, b) => b.value - a.value || a.one - b.one)[0];
}

const isDoing = (s: GameState, lord: number, kind: Effort['kind']): boolean => s.efforts.some((effort) => effort.from === lord && effort.kind === kind);
const isProvokedBy = (s: GameState, lord: number, other: number): boolean => s.efforts.some(({ from, to, kind }) => from === other && to === lord && kind === 'provoke');
const hasSpareTicket = (s: GameState, lord: number): boolean => (s.factions[lord]?.tickets ?? 0) > KEPT_TICKETS;
const lordsOf = (s: GameState): number[] => s.factions.flatMap((_, lord) => (isFreeLord(s, lord) ? [lord] : []));

/** Small lords befriend the strongest neighbour, before tickets are spent on anything else, and give up courting whoever provokes them. */
export function seekProtectors(w: World, s: GameState): void {
  const weight = scales(w, s);
  s.efforts = s.efforts.filter(({ from, to, kind }) => kind !== 'improve' || from === s.player || !isProvokedBy(s, from, to));
  for (const lord of lordsOf(s)) {
    if (!hasSpareTicket(s, lord) || isDoing(s, lord, 'improve') || random(s) >= PROTECTOR_CHANCE) continue;
    const open = rivalsAmong(s, borderingFactions(w, s, lord)).filter((other) => !isHated(w, s, lord, other) && !friendly(s, lord, other) && !isProvokedBy(s, lord, other) && effortProblem(w, s, lord, other, 'improve') === null);
    const strongest = best(open, (other) => weight(other, lord));
    if (strongest && strongest.value >= OUTWEIGHS) startEffort(w, s, lord, strongest.one, 'improve');
  }
}

/** Lords give up provoking whoever has become stronger, provoke the weakest neighbour they outweigh, and befriend those they want to win over. */
export function relate(w: World, s: GameState): void {
  const weight = scales(w, s);
  s.efforts = s.efforts.filter(({ from, to, kind }) => kind !== 'provoke' || from === s.player || weight(from, to) >= 1);
  const atWar = countriesAtWar(s);
  for (const lord of lordsOf(s)) {
    if (!hasSpareTicket(s, lord)) continue;
    const wants = (kind: Effort['kind'], chance: number) => !isDoing(s, lord, kind) && random(s) < chance;
    const [provokes, improves] = [wants('provoke', PROVOKE_CHANCE) && !atWar.has(lord), wants('improve', IMPROVE_CHANCE)];
    if (!provokes && !improves) continue;
    const around = borderingFactions(w, s, lord);
    const rivals = rivalsAmong(s, around);
    if (provokes) {
      const prey = rivals.filter((other) => !friendly(s, lord, other) && !isHated(w, s, lord, other) && !isFriend(w, s, lord, other) && !truceBetween(s, lord, other) && effortProblem(w, s, lord, other, 'provoke') === null);
      const weakest = best(prey, (other) => weight(lord, other));
      if (weakest && weakest.value >= OUTWEIGHS) startEffort(w, s, lord, weakest.one, 'provoke');
    }
    if (!improves || !hasSpareTicket(s, lord)) continue;
    const useful = rivals.filter((other) => !isHated(w, s, lord, other) && enemiesOf(s, other).some((enemy) => isHated(w, s, lord, enemy)));
    const wanted = [...new Set([...useful, ...courted(w, s, lord, around)])].filter((other) => !isProvokedBy(s, lord, other)).sort((a, b) => a - b);
    const target = wanted[randomIndex(s, wanted.length)];
    if (target !== undefined) startEffort(w, s, lord, target, 'improve');
  }
}

// ---------- War ----------

/** Lords with a hated neighbour they can beat declare war. */
export function pickWars(w: World, s: GameState): TurnEvent[] {
  if (s.turn <= FIRST_WAR_AFTER) return [];
  return lordsOf(s).flatMap((lord): TurnEvent[] => {
    if (random(s) >= WAR_CHANCE || countriesAtWar(s).has(lord)) return [];
    // Chieftains never attack, so a war with them is no burden.
    const isLeftAlone = (other: number) => other === s.player && enemiesOf(s, other).filter((enemy) => s.factions[enemy]?.kind === 'major').length >= MAX_WARS_OF_PLAYER;
    const hated = rivalsAmong(s, borderingFactions(w, s, lord)).filter((other) => isHated(w, s, lord, other) && canDeclareWar(s, lord, other) && !isLeftAlone(other));
    const easiest = best(hated, (other) => armyOdds(w, s, lord, other));
    return easiest && easiest.value >= SURE_TO_WIN ? declareWar(w, s, lord, easiest.one) : [];
  });
}
