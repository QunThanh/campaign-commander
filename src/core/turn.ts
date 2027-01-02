import { answerCall } from './calls.ts';
import { concludeParley } from './council.ts';
import { fightersOf, hostile, punishmentBetween, warBetween, warsBehind } from './diplomacy.ts';
import { payAnnexations } from './annex.ts';
import { advanceVassals } from './vassals.ts';
import { advanceAssimilation } from './assimilation.ts';
import { ascending, assaults, clashes, destroy, dropOrder, loseForGood, type Turn } from './battle.ts';
import { bombard, leaveTaken, retreatEngines } from './bombard.ts';
import { balanceBooks, growPeople } from './economy.ts';
import { attackable, canCapture, enemyAt, heldByFriend, nextStop, routeOf } from './march.ts';
import { eliminate, settle } from './peace.ts';
import { advancePledges } from './pledges.ts';
import { punishTyrants } from './punish.ts';
import { secede } from './rebels.ts';
import { recoverCorps } from './recruit.ts';
import { advanceRelations, expireAlliances } from './relations.ts';
import type { World } from './rules.ts';
import { refuseCeasefire } from './settlement.ts';
import { advanceStability, healScars, warnOfUnrest } from './stability.ts';
import { advanceTickets } from './tickets.ts';
import { advanceTyranny } from './tyranny.ts';
import { holdVotes } from './vote.ts';
import { advanceWorks, needsRepair, repairStep } from './works.ts';
import { addUnit, FULL_WALL, holderOf, isSea, joinedHomes, menOf, moveCorps, removeCorps, withCorpsIndex, type Corps, type GameState, type TurnEvent } from './state.ts';

function cancelOrder(t: Turn, corps: Corps, province: number): void {
  t.events.push({ type: 'orderCancelled', corps: corps.id, faction: corps.faction, province });
  dropOrder(t, corps);
}

function march(t: Turn, corps: Corps): void {
  const { w, s, events, arrived } = t;
  if (corps.resting) {
    corps.resting = false;
    return;
  }
  const { order } = corps;
  if (order?.type !== 'attack' && order?.type !== 'move') return;
  const attacks = order.type === 'attack';
  const sensible = attacks ? canCapture(w, corps) && attackable(s, corps.faction, order.to) : isSea(s, order.to) || heldByFriend(s, corps.faction, order.to);
  const path = sensible ? routeOf(w, s, corps, order.to) : null;
  if (!path) return cancelOrder(t, corps, order.to);

  const from = corps.at;
  const end = path.length - 1;
  const stop = nextStop(s, path, 0, w.rules.movement.speed(w, corps));
  corps.cameFrom = from;
  if (attacks && end === 0) arrived.add(corps.id);
  for (let step = 1; step <= stop; step++) {
    if (attacks && step === end) {
      arrived.add(corps.id);
      break;
    }
    corps.cameFrom = corps.at;
    moveCorps(s, corps, path[step] as number);
    if (enemyAt(s, corps.faction, corps.at)) break;
  }
  if (corps.at !== from) t.moved.add(corps.id);
  if (corps.at !== from) events.push({ type: 'marched', corps: corps.id, faction: corps.faction, from, to: corps.at });
  if (!attacks && corps.at === order.to && !enemyAt(s, corps.faction, corps.at)) corps.order = null;
}

function merge(t: Turn, corps: Corps): void {
  const { s, events } = t;
  if (corps.order?.type !== 'merge') return;
  const { into } = corps.order;
  const target = s.corps.find((other) => other.id === into);
  if (!target || target === corps || target.faction !== corps.faction || target.at !== corps.at || target.engaged) return cancelOrder(t, corps, corps.at);
  // Counted before the men are in one corps.
  target.homes = joinedHomes(target, corps);
  for (const unit of corps.units) addUnit(target, unit, corps.wins);
  target.engines += corps.engines;
  // A merged corps starts anew: its losses no longer count.
  Object.assign(target, { full: menOf(target), lost: 0, raised: target.raised + corps.raised });
  events.push({ type: 'merged', corps: corps.id, into, faction: corps.faction, province: corps.at });
  removeCorps(s, corps);
}

function attrition({ w, s, events, weakened }: Turn): void {
  // Everybody's situation is judged before anyone loses men.
  const strains = s.corps.map((corps) => ({ corps, strain: w.rules.supply.strain(w, s, corps) }));
  for (const { corps, strain } of strains) {
    corps.cutOffTurns = strain?.cutOff ? corps.cutOffTurns + 1 : 0;
    if (!strain) continue;
    const lost = loseForGood(corps, strain.loss);
    if (lost > 0) weakened.add(corps.id);
    events.push({ type: 'attrition', corps: corps.id, faction: corps.faction, province: corps.at, lost, cutOff: strain.cutOff, surrounded: strain.surrounded });
  }
}

/** Corps without men are gone, and so are those a fight has left with only a few. */
function dropSmallCorps(t: Turn): void {
  const { breakUpMen } = t.w.bundle.balance.combat;
  // Engines are only lost with the last man who guards them.
  const isLost = (corps: Corps) => menOf(corps) === 0 || (corps.engines === 0 && t.fought.has(corps.id) && menOf(corps) < breakUpMen);
  for (const corps of t.s.corps.filter(isLost)) destroy(t, corps);
}

/** Corps at home recover, the computer builds and raises new ones, and the people grow. Whoever is at war thinks of corps first. */
function recruit({ w, s, weakened, assaulted, shelled }: Turn): void {
  recoverCorps(w, s, (corps) => weakened.has(corps.id) || assaulted.has(corps.at) || shelled.has(corps.at));
  const isAtWar = fightersOf(s);
  const all = s.factions.map((_, i) => i);
  w.rules.ai.build(w, s, all.filter((faction) => !isAtWar.has(faction)));
  w.rules.ai.recruit(w, s);
  w.rules.ai.build(w, s, all.filter((faction) => isAtWar.has(faction)));
  growPeople(w, s, assaulted);
}

function repair({ w, s, events, assaulted, shelled }: Turn): void {
  const { combat } = w.bundle.balance;
  const garrison = w.rules.setup.garrison(w, s.difficulty);
  // What is left to spend, for the player all there is.
  const budget = w.rules.ai.repairBudget(w, s);
  budget[s.player] = s.factions[s.player]?.money ?? 0;
  s.owner.forEach((owner, province) => {
    if (assaulted.has(province)) return;
    if (owner === 0) s.garrison[province] = garrison;
    if (!shelled.has(province)) s.militiaLost[province] = Math.max(0, (s.militiaLost[province] ?? 0) - combat.militiaRecovery);
    if (shelled.has(province) || !needsRepair(w, s, province)) return;
    const [holder, { points, cost }] = [holderOf(s, province) - 1, repairStep(w, s, province)];
    const country = s.factions[holder];
    if (country && cost > 0) {
      const left = (budget[holder] ?? 0) - cost;
      // Without enough money the work rests.
      if (left < 0) return;
      budget[holder] = left;
      country.money -= cost;
    }
    s.wall[province] = (s.wall[province] ?? 0) + points;
    if (s.wall[province] !== FULL_WALL) return;
    s.repairing[province] = false;
    events.push({ type: 'wallRepaired', province });
  });
}

/** Factions without land leave the game. */
function removeLost({ w, s, events }: Turn): void {
  const owners = new Set(s.owner);
  s.factions.forEach((faction, i) => {
    if (!faction.alive || owners.has(i + 1)) return;
    events.push(...eliminate(w, s, i));
    events.push({ type: 'eliminated', faction: i });
  });
}

/** Ends the game when the player has no land left, or no other lord remains. Allies and own vassals are lords like all others: vassals have to be annexed. */
export function judge(s: GameState): TurnEvent[] {
  if (s.outcome) return [];
  const rivals = s.factions.some((faction, i) => faction.alive && faction.kind === 'major' && i !== s.player);
  s.outcome = !s.factions[s.player]?.alive ? 'lost' : rivals ? null : 'won';
  return s.outcome ? [{ type: 'gameOver', outcome: s.outcome }] : [];
}

/** Pacts that have run out are forgotten. */
function expirePacts(s: GameState): void {
  s.truces = s.truces.filter((pact) => pact.until > s.turn);
  s.refusals = s.refusals.filter((pact) => pact.until > s.turn);
}

const enemiesOfPlayer = (s: GameState): Set<number> => new Set(s.factions.flatMap(({ alive }, i) => (alive && hostile(s, s.player, i) ? [i] : [])));

/** Tells the player of those who have turned against it because of the wars of others. Who punishes whom is told at once for all of them. */
function tellOfEnemies(s: GameState, before: ReadonlySet<number>): TurnEvent[] {
  return [...enemiesOfPlayer(s)].filter((faction) => !before.has(faction) && !warBetween(s, s.player, faction) && !punishmentBetween(s, s.player, faction)).flatMap((faction): TurnEvent[] => {
    const [war] = warsBehind(s, s.player, faction);
    return war ? [{ type: 'becameEnemy', faction, ...war }] : [];
  });
}

function play(t: Turn): void {
  const { w, s, events } = t;
  const before = enemiesOfPlayer(s);
  // The turn in which a province could be won over has passed.
  s.ballots = [];
  s.renewals = [];
  // Not answering is an answer.
  for (const { from } of [...s.peaceOffers]) refuseCeasefire(w, s, from, s.player);
  for (const { from, on } of [...s.calls]) events.push(...answerCall(w, s, from, on, false));
  for (const parley of [...s.parleys]) events.push(...concludeParley(w, s, parley, true));
  for (const corps of [...s.corps]) march(t, corps);
  clashes(t);
  bombard(t);
  assaults(t);
  leaveTaken(t);
  for (const corps of [...s.corps]) merge(t, corps);
  attrition(t);
  balanceBooks(t);
  events.push(...payAnnexations(w, s));
  retreatEngines(t);
  dropSmallCorps(t);
  recruit(t);
  advanceWorks(t);
  advanceAssimilation(t);
  const angry = advanceStability(t);
  secede(t, [...new Set([...angry, ...advancePledges(t)])]);
  repair(t);
  removeLost(t);
  events.push(...holdVotes(w, s), ...w.rules.ai.answerVotes(w, s));
  settle(w, s);
  // Before the computer can begin a new war: whoever has made peace since the last turn has nothing left of the old one.
  healScars(s);
  events.push(...w.rules.ai.diplomacy(w, s));
  events.push(...advanceRelations(w, s));
  events.push(...advanceVassals(w, s));
  advanceTyranny(w, s);
  const punished = punishTyrants(w, s);
  if (punished.length > 0) settle(w, s);
  events.push(...punished);
  healScars(s);
  s.turn++;
  advanceTickets(w, s);
  expirePacts(s);
  const ended = expireAlliances(w, s);
  if (ended.length > 0) settle(w, s);
  events.push(...ended, ...tellOfEnemies(s, before), ...warnOfUnrest(w, s));
  // When the player decides as well, so that the taxes of a turn and what they do to the people follow the same level.
  w.rules.ai.govern(w, s);
  // Last of all, so that the orders fit the relations of the turn they are carried out in.
  w.rules.ai.orders(w, s);
  events.push(...judge(s));
}

/** Plays one turn for everybody. The given state is not changed. */
export function runTurn(world: World, state: GameState): { state: GameState; events: TurnEvent[] } {
  if (state.outcome) return { state, events: [] };
  const s = structuredClone(state);
  // Nothing may depend on the order of this list, so it is always the same.
  s.corps.sort((a, b) => ascending(a.id, b.id));
  const turn: Turn = { w: world, s, events: [], arrived: new Set(), assaulted: new Set(), shelled: new Set(), weakened: new Set(), fought: new Set(), moved: new Set(), paused: new Set() };
  withCorpsIndex(s, () => play(turn));
  return { state: s, events: turn.events };
}
