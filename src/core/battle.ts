import { friendly, hostile, principalOf, recordKilled } from './diplomacy.ts';
import { creditWin } from './experience.ts';
import { attackable, canCapture, enemyAt, guardsOf, heldByFriend, routeOf } from './march.ts';
import { eliminate } from './peace.ts';
import { random } from './random.ts';
import type { World } from './rules.ts';
import { stabilityWhenTaken } from './stability.ts';
import { addTyranny, gainOfLand } from './tyranny.ts';
import { wallFell } from './works.ts';
import { addUnit, changeHands, corpsAt, handOver, holderOf, isSea, joinedHomes, menOf, moveCorps, removeCorps, SCAR, scar, type Corps, type GameState, type TurnEvent } from './state.ts';

/** Notes for one turn, shared by its steps. */
export interface Turn {
  w: World;
  s: GameState;
  events: TurnEvent[];
  /** Corps that reached the province they are to attack. They wait at its border. */
  arrived: Set<number>;
  /** Provinces attacked this turn. */
  assaulted: Set<number>;
  /** Provinces whose walls were under fire this turn. */
  shelled: Set<number>;
  /** Corps that lost men this turn, in a fight or to hunger. */
  weakened: Set<number>;
  /** Corps that were in a fight this turn. */
  fought: Set<number>;
  /** Corps that marched or fell back this turn. */
  moved: Set<number>;
  /** Countries without enough money this turn to go on assimilating. */
  paused: Set<number>;
}

const totalMen = (corps: readonly Corps[]): number => corps.reduce((sum, one) => sum + menOf(one), 0);
export const ascending = (a: number, b: number): number => a - b;

/** Leaves the given share of every unit and returns the men lost. */
export function hurt(corps: Corps, share: number): number {
  const before = menOf(corps);
  corps.units = corps.units.map((unit) => ({ ...unit, men: Math.round(unit.men * share) })).filter((unit) => unit.men > 0);
  return before - menOf(corps);
}

/** Takes one man, for shares so small that they round to nobody. */
function loseOne(corps: Corps): number {
  const unit = [...corps.units].sort((a, b) => b.men - a.men)[0];
  if (!unit) return 0;
  corps.units = corps.units.map((one) => (one === unit ? { ...one, men: one.men - 1 } : one)).filter(({ men }) => men > 0);
  return 1;
}

/** Takes a share of the men, one at least, who will not recover like the wounded. Returns how many. */
export function loseForGood(corps: Corps, share: number): number {
  const lost = hurt(corps, 1 - share) || loseOne(corps);
  corps.full = Math.max(menOf(corps), corps.full - lost);
  return lost;
}

const luck = ({ w, s }: Turn): number => {
  const range = w.bundle.balance.combat.luck;
  return 1 - range + random(s) * 2 * range;
};

/** Everybody in a fight, each once. */
export const partiesOf = (corps: readonly Corps[], ...more: (number | null)[]): number[] =>
  [...new Set([...corps.map((one) => one.faction), ...more.filter((one) => one !== null)])].sort(ascending);

/** Who a group fights for: the player if it takes part, else the faction with the most men. */
function leaderOf(s: GameState, group: readonly Corps[]): number {
  const factions = [...new Set(group.map((corps) => corps.faction))].sort(ascending);
  if (factions.includes(s.player)) return s.player;
  const men = (faction: number) => totalMen(group.filter((corps) => corps.faction === faction));
  return factions.reduce((best, faction) => (men(faction) > men(best) ? faction : best), factions[0] ?? 0);
}

export function dropOrder(t: Turn, corps: Corps): void {
  corps.order = null;
  corps.engaged = false;
  t.arrived.delete(corps.id);
}

export function destroy(t: Turn, corps: Corps): void {
  t.events.push({ type: 'destroyed', corps: corps.id, faction: corps.faction, province: corps.at });
  dropOrder(t, corps);
  removeCorps(t.s, corps);
}

/** The best neighbour to fall back to: friendly, without enemies, away from the winner's road. */
function refuge({ w, s }: Turn, corps: Corps, avoid: ReadonlySet<number>): number | undefined {
  const score = (province: number) => (enemyAt(s, corps.faction, province) ? 2 : 0) + (avoid.has(province) ? 1 : 0);
  return (w.graph.neighbours[corps.at] ?? []).filter((next) => heldByFriend(s, corps.faction, next)).sort((a, b) => score(a) - score(b) || a - b)[0];
}

/** Whether a corps can go to a place without a fight. */
const isSafe = (s: GameState, faction: number, place: number): boolean =>
  !enemyAt(s, faction, place) && (isSea(s, place) || heldByFriend(s, faction, place));

/** Where a corps beaten at sea goes: back, else to a friendly coast, else to a free zone, rather not one the winners came from. */
function seaRefuge({ w, s }: Turn, corps: Corps, winners: readonly Corps[]): number | undefined {
  const { at, cameFrom, faction } = corps;
  const near = (w.graph.ways[at] ?? []).filter((place) => isSafe(s, faction, place));
  if (cameFrom !== null && near.includes(cameFrom)) return cameFrom;
  const zones = near.filter((place) => isSea(s, place));
  return near.find((place) => !isSea(s, place)) ?? zones.find((zone) => winners.every((one) => one.cameFrom !== zone)) ?? zones[0];
}

/** Losses of one side in a battle, per corps, credited to the enemy's war. */
function sufferLosses(t: Turn, side: readonly Corps[], share: number, by: number | null): number {
  for (const corps of side) t.fought.add(corps.id);
  return loseMen(t, side, share, by);
}

/** Losses of corps under fire, who are not in a fight. None of them is lost by it: the last man stays. They earn nobody points, which would tell how many are behind the wall. */
export const shellCorps = (t: Turn, side: readonly Corps[], share: number): number => loseMen(t, side.filter((corps) => menOf(corps) > 1), 1 - share, null);

/** Leaves the given share of every corps. The others are wounded and may come back. */
function loseMen({ s, weakened }: Turn, side: readonly Corps[], share: number, by: number | null): number {
  let lost = 0;
  for (const corps of side) {
    const men = hurt(corps, share);
    if (men > 0) {
      weakened.add(corps.id);
      corps.lost = Math.max(0, corps.full - menOf(corps));
    }
    if (by !== null) recordKilled(s, corps.faction, by, men);
    lost += men;
  }
  return lost;
}

/** A beaten corps leaves the province, or is lost when it has nowhere to go. */
function fallBack(t: Turn, corps: Corps, to: number | undefined, by: number): void {
  const { order } = corps;
  dropOrder(t, corps);
  if (to !== undefined) {
    if (order && 'to' in order) t.events.push({ type: 'orderCancelled', corps: corps.id, faction: corps.faction, province: order.to });
    t.moved.add(corps.id);
    return moveCorps(t.s, corps, to);
  }
  recordKilled(t.s, corps.faction, by, menOf(corps));
  destroy(t, corps);
}

// ---------- Clashes on the road ----------

interface Encounter { intruders: Corps[]; others: Corps[]; walls: boolean }

function encounterAt({ s, arrived }: Turn, province: number): Encounter | null {
  const here = corpsAt(s, province).filter((corps) => !(arrived.has(corps.id) && corps.order?.type === 'attack' && corps.order.to === province));
  const defenders = here.filter((corps) => heldByFriend(s, corps.faction, province));
  const intruders = here.filter((corps) => defenders.some((other) => hostile(s, corps.faction, other.faction)));
  const fighting = (corps: readonly Corps[], foes: readonly Corps[]) => corps.filter(({ faction }) => foes.some((foe) => hostile(s, faction, foe.faction)));
  // Friends who have no quarrel with the other side keep out of it.
  if (intruders.length > 0) return { intruders, others: fighting(defenders, intruders), walls: true };
  // Two armies may also meet on the land of somebody who does not take part.
  for (const first of here) {
    const others = here.filter((corps) => hostile(s, corps.faction, first.faction));
    if (others.length > 0) return { intruders: fighting(here.filter((corps) => friendly(s, corps.faction, first.faction)), others), others, walls: false };
  }
  return null;
}

function clashAt(t: Turn, province: number): void {
  const found = encounterAt(t, province);
  if (!found) return;
  const { w, s } = t;
  const { intruders, others, walls } = found;
  const { fieldPower, fortification, clashLosses, winWorth } = w.rules.combat;
  const attack = fieldPower(w, s, intruders) * luck(t);
  const defence = fieldPower(w, s, others) * (walls ? fortification(w, s, province) : 1);
  const won = attack > defence;
  const [winners, losers] = won ? [intruders, others] : [others, intruders];
  const [winner, loser] = [leaderOf(s, winners), leaderOf(s, losers)];
  const ratio = Math.min(attack, defence) / Math.max(attack, defence, 1);
  const kept = clashLosses(w, ratio);
  const road = new Set(winners.flatMap((corps) => (corps.order?.type === 'attack' || corps.order?.type === 'move' ? (routeOf(w, s, corps, corps.order.to) ?? []) : [])));
  const factions = partiesOf([...winners, ...losers]);
  const winnerLost = sufferLosses(t, winners, kept.winner, loser);
  const loserLost = sufferLosses(t, losers, kept.loser, winner);
  scar(s, province, SCAR.fought);
  t.events.push({ type: 'clash', province, winner, loser, factions, winnerLost, loserLost });
  creditWin(winners, winWorth(w, ratio));
  if (won || !walls) for (const corps of winners) corps.resting = true;
  for (const corps of losers) {
    if (isSea(s, province)) {
      fallBack(t, corps, seaRefuge(t, corps, winners), winner);
      continue;
    }
    // Nobody embarks into the arms of an enemy.
    const canGoBack = corps.cameFrom !== null && corps.cameFrom !== province && !(isSea(s, corps.cameFrom) && enemyAt(s, corps.faction, corps.cameFrom));
    const wayBack = !won && canGoBack ? (corps.cameFrom ?? undefined) : undefined;
    fallBack(t, corps, wayBack ?? refuge(t, corps, road), winner);
  }
}

export function clashes(t: Turn): void {
  const places = [...new Set(t.s.corps.map((corps) => corps.at))].sort(ascending);
  for (const province of places) clashAt(t, province);
}

// ---------- Attacks on provinces ----------

/** When rivals attack the same province, only the strongest side fights; ties go to the lower faction. */
function strongestSide({ w, s }: Turn, attackers: Corps[], province: number): Corps[] {
  let best: Corps[] = [];
  let bestPower = -1;
  for (const faction of [...new Set(attackers.map((corps) => corps.faction))].sort(ascending)) {
    const side = attackers.filter((corps) => friendly(s, faction, corps.faction));
    const power = w.rules.combat.attackPower(w, s, side, province);
    if (power <= bestPower) continue;
    best = side;
    bestPower = power;
  }
  return best;
}

/** The seat of a chieftain has fallen: its land and its remaining men go over to the winner. */
function chieftainJoins(t: Turn, chieftain: number, to: number, side: Corps[]): void {
  const { w, s, events } = t;
  const provinces = s.owner.flatMap((owner, province) => (owner === chieftain + 1 ? [province] : []));
  const left = s.corps.filter((corps) => corps.faction === chieftain);
  events.push({ type: 'chieftainJoined', faction: chieftain, by: to, provinces, men: totalMen(left) });
  const host = [...side].sort((a, b) => Number(b.faction === to) - Number(a.faction === to) || menOf(b) - menOf(a) || a.id - b.id)[0];
  for (const corps of left) {
    dropOrder(t, corps);
    if (corps.engines === 0 && menOf(corps) < w.bundle.balance.combat.minMen) {
      if (host) {
        host.homes = joinedHomes(host, corps);
        for (const unit of corps.units) addUnit(host, unit, corps.wins);
        host.full += menOf(corps);
        host.raised += corps.raised;
      }
      removeCorps(s, corps);
    }
  }
  events.push(...addTyranny(w, s, to, gainOfLand(w, s, provinces), 'land'));
  handOver(s, chieftain, to, 'taken', (province) => stabilityWhenTaken(w, s, province));
  events.push(...eliminate(w, s, chieftain));
}

/** Changes owner or occupier after a won assault. */
function takeProvince(t: Turn, province: number, by: number, side: Corps[]): void {
  const { w, s, events } = t;
  const owner = (s.owner[province] ?? 0) - 1;
  s.repairing[province] = false;
  if (owner < 0) {
    changeHands(s, province, { owner: by + 1 });
    s.garrison[province] = 0;
    events.push({ type: 'captured', province, by, from: null });
    return;
  }
  if (!hostile(s, by, owner)) {
    changeHands(s, province, { occupier: 0 });
    events.push({ type: 'liberated', province, owner, by });
    return;
  }
  const taker = principalOf(s, by, owner);
  const faction = s.factions[owner];
  if (faction?.kind !== 'chieftain') {
    changeHands(s, province, { occupier: taker + 1 });
    events.push({ type: 'occupied', province, by: taker, from: owner });
    return;
  }
  events.push({ type: 'captured', province, by: taker, from: owner });
  if (faction.capital === province) return chieftainJoins(t, owner, taker, side);
  events.push(...addTyranny(w, s, taker, gainOfLand(w, s, [province]), 'land'));
  changeHands(s, province, { owner: taker + 1, stability: stabilityWhenTaken(w, s, province) });
}

function defendersFlee(t: Turn, province: number, by: number): void {
  const { breakUpMen } = t.w.bundle.balance.combat;
  for (const corps of corpsAt(t.s, province)) {
    // The men of a fallen chieftain have already changed sides.
    if (friendly(t.s, corps.faction, by) || !hostile(t.s, corps.faction, by)) continue;
    fallBack(t, corps, corps.engines === 0 && menOf(corps) < breakUpMen ? undefined : refuge(t, corps, new Set()), by);
  }
}

/** An attack with its strength, measured while everybody still stands where the turn brought them. */
interface Assault { province: number; side: Corps[]; attacker: number; defenders: readonly Corps[]; luck: number; attack: number; defence: number; joint: number }

function planAssault(t: Turn, province: number, candidates: Corps[]): Assault | null {
  const { w, s } = t;
  const { combat } = w.rules;
  const side = strongestSide(t, candidates.filter((corps) => canCapture(w, corps) && attackable(s, corps.faction, province)), province);
  if (side.length === 0) return null;
  const chance = luck(t);
  const attackers = side.map(({ faction }) => faction);
  return {
    province, side, attacker: leaderOf(s, side), luck: chance,
    defenders: guardsOf(s, province, attackers),
    attack: combat.attackPower(w, s, side, province) * chance, defence: combat.defencePower(w, s, province, attackers), joint: combat.jointBonus(w, s, side, province),
  };
}

function assaultAt(t: Turn, plan: Assault): void {
  const { w, s, events } = t;
  const { combat } = w.rules;
  const { province, defence } = plan;
  // Corps that a stronger attack has just driven out of their own province, or left with too few men, no longer take part.
  const side = plan.side.filter((corps) => t.arrived.has(corps.id) && canCapture(w, corps) && attackable(s, corps.faction, province));
  if (side.length === 0) return;
  const isWhole = side.length === plan.side.length;
  const attacker = isWhole ? plan.attacker : leaderOf(s, side);
  const attack = isWhole ? plan.attack : combat.attackPower(w, s, side, province) * plan.luck;
  const joint = isWhole ? plan.joint : combat.jointBonus(w, s, side, province);
  t.assaulted.add(province);
  const defender = holderOf(s, province) > 0 ? holderOf(s, province) - 1 : null;
  const defenders = plan.defenders.filter((corps) => corpsAt(s, province).includes(corps) && heldByFriend(s, corps.faction, province));
  const won = attack > defence;
  const wall = s.wall[province] ?? 0;
  if (wall > 0) s.wall[province] = Math.max(0, Math.round(wall - combat.wallDamage(w, s, side, won)));

  const landed = side.some((corps) => isSea(s, corps.at));
  const ratio = Math.min(attack, defence) / Math.max(attack, defence, 1);
  const kept = combat.assaultLosses(w, ratio, won);
  const attackersLost = sufferLosses(t, side, kept.attackers, defender);
  const garrison = s.garrison[province] ?? 0;
  s.garrison[province] = won ? 0 : Math.round(garrison * kept.defenders);
  const defendersLost = sufferLosses(t, defenders, kept.defenders, attacker) + garrison - (s.garrison[province] ?? 0);
  events.push({ type: 'assault', province, attacker, defender, factions: partiesOf([...side, ...defenders], defender), won, attackersLost, defendersLost, wall: s.wall[province] ?? 0, joint, landed });
  scar(s, province, won ? SCAR.stormed : SCAR.fought);
  // Marching into a province that no corps holds teaches nobody anything.
  if (won && defenders.length > 0) creditWin(side, combat.winWorth(w, ratio));
  if (!won) {
    creditWin(defenders, combat.winWorth(w, ratio));
    if (wall > 0 && s.wall[province] === 0) wallFell(s, province);
    for (const corps of side) corps.engaged = true;
    return;
  }
  for (const corps of side) dropOrder(t, corps);
  takeProvince(t, province, attacker, side);
  defendersFlee(t, province, attacker);
  if (!heldByFriend(s, attacker, province)) return;
  for (const corps of side) {
    if (corps.faction !== attacker || corps.at === province) continue;
    corps.cameFrom = corps.at;
    moveCorps(s, corps, province);
  }
}

/**
 * All attacks of a turn happen at the same time: their strength is measured before any of them changes the
 * board. The clearest victories count first, so when two corps attack each other the better one gets through.
 */
export function assaults(t: Turn): void {
  const byTarget = new Map<number, Corps[]>();
  for (const corps of t.s.corps) {
    if (!t.arrived.has(corps.id) || corps.order?.type !== 'attack') continue;
    byTarget.set(corps.order.to, [...(byTarget.get(corps.order.to) ?? []), corps]);
  }
  const plans = [...byTarget].sort(([a], [b]) => a - b).flatMap(([province, corps]) => planAssault(t, province, corps) ?? []);
  const margin = ({ attack, defence }: Assault) => attack / Math.max(1, defence);
  for (const plan of plans.sort((a, b) => margin(b) - margin(a) || a.province - b.province)) assaultAt(t, plan);
}
