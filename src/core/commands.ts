import { bombardProblem, type BombardProblem } from './bombard.ts';
import { alliesOf, allied, recentlyRefused, truceBetween, warBetween } from './diplomacy.ts';
import { rememberPeak } from './economy.ts';
import { attackable, canCapture, heldByFriend, routeOf } from './march.ts';
import { acceptCeasefire, canDeclareWar, declareWar, demandProblem, proposeCeasefire, refuseCeasefire, settle, signPeace, type Demand, type DemandProblem } from './peace.ts';
import { random } from './random.ts';
import { hasMaxCorps, isHome, raiseCorps, type RaiseProblem } from './recruit.ts';
import { ally, breakAlliance, opinionOf, startEffort, type EffortProblem } from './relations.ts';
import type { World } from './rules.ts';
import { addCorps, holderOf, homecoming, menOf, newCorps, removeCorps, type Corps, type CorpsKind, type Effort, type GameState, type Order, type TurnEvent, type Unit } from './state.ts';
import { judge } from './turn.ts';

/** Everything the player can do between two turns. Provinces and factions are indexes. */
export type Command =
  | { type: 'order'; corps: number; order: Order }
  | { type: 'clearOrder'; corps: number }
  | { type: 'split'; corps: number }
  | { type: 'disband'; corps: number }
  | { type: 'raise'; province: number; kind: CorpsKind; men: number }
  | { type: 'declareWar'; on: number }
  | { type: 'offerAlliance'; to: number }
  | { type: 'endAlliance'; with: number }
  | { type: 'effort'; on: number; kind: Effort['kind'] }
  | { type: 'stopEffort'; on: number }
  | { type: 'proposeCeasefire'; to: number }
  | { type: 'answerCeasefire'; from: number; accept: boolean }
  | { type: 'demandPeace'; from: number; demand: Demand }
  | { type: 'build'; province: number; building: string }
  | { type: 'toggleRepair'; province: number };

/** Why a command was refused, for the interface to put into words. */
export type Problem =
  | DemandProblem | 'gameOver' | 'noCorps' | 'engaged' | 'badTarget' | 'friendly' | 'notFriendly' | 'needsWar' | 'noRoute' | 'hasEngines' | 'tooFew' | 'tooFewToAttack' | 'notYours'
  | RaiseProblem | BombardProblem | 'atWar' | 'notAtWar' | 'truce' | 'alreadyAllied' | 'notAllied' | 'maxAllies'
  | EffortProblem | 'notActing' | 'tooCold' | 'tooSoon' | 'noOffer' | 'notBuildable' | 'alreadyBuilt' | 'oncePerTurn' | 'notDamaged';

type Result = TurnEvent[] | Problem;

/** Why a corps cannot take an order, or null. Orders of the computer follow the same rules. */
export function orderProblem(w: World, s: GameState, corps: Corps, order: Order): Problem | null {
  if (corps.engaged) return 'engaged';
  if (order.type === 'defend') return null;
  if (order.type === 'merge') {
    const target = s.corps.find((other) => other.id === order.into);
    const fits = target && target !== corps && target.faction === corps.faction && target.at === corps.at && !target.engaged && target.order?.type !== 'merge';
    return fits ? null : 'badTarget';
  }
  if (order.type === 'bombard') return bombardProblem(w, s, corps, order.to);
  if (s.owner[order.to] === undefined) return 'badTarget';
  const ours = heldByFriend(s, corps.faction, order.to);
  if (order.type === 'attack') {
    if (corps.engines > 0) return 'hasEngines';
    if (!canCapture(w, corps)) return 'tooFewToAttack';
    if (ours) return 'friendly';
    if (!attackable(s, corps.faction, order.to)) return 'needsWar';
  }
  if (order.type === 'move') {
    if (order.to === corps.at) return 'badTarget';
    if (!ours) return 'notFriendly';
  }
  return routeOf(w, s, corps, order.to) ? null : 'noRoute';
}

/** Corps waiting to join this one have nobody to wait for once it has other plans. */
function releaseMergers(s: GameState, target: Corps): void {
  for (const corps of s.corps) if (corps.order?.type === 'merge' && corps.order.into === target.id) corps.order = null;
}

function withCorps(s: GameState, id: number, run: (corps: Corps) => Result): Result {
  const corps = s.corps.find((one) => one.id === id && one.faction === s.player);
  if (!corps) return 'noCorps';
  return corps.engaged ? 'engaged' : run(corps);
}

function giveOrder(w: World, s: GameState, corps: Corps, order: Order): Result {
  const problem = orderProblem(w, s, corps, order);
  if (problem) return problem;
  if (order.type !== 'defend') releaseMergers(s, corps);
  corps.order = { ...order };
  if (order.type !== 'merge') return [];
  const target = s.corps.find((other) => other.id === order.into);
  if (target) target.order = { type: 'defend' };
  return [];
}

function split(w: World, s: GameState, corps: Corps): Result {
  if (menOf(corps) < 2) return 'tooFew';
  if (hasMaxCorps(w, s, s.player)) return 'tooManyCorps';
  let odd = false;
  const half: Unit[] = corps.units.map((unit) => {
    // Units with an odd number of men take turns giving the extra man away.
    const men = odd ? Math.ceil(unit.men / 2) : Math.floor(unit.men / 2);
    if (unit.men % 2 === 1) odd = !odd;
    return { ...unit, men };
  });
  corps.units = corps.units.map((unit, i) => ({ ...unit, men: unit.men - (half[i]?.men ?? 0) })).filter((unit) => unit.men > 0);
  releaseMergers(s, corps);
  corps.order = null;
  const made = newCorps(s, corps.faction, corps.at, half.filter((unit) => unit.men > 0), 0, { ...corps.homes });
  // The corps that was there keeps the larger half of everything.
  const [engines, full, lost] = [corps.engines, corps.full, corps.lost].map((all) => Math.floor(all / 2)) as [number, number, number];
  Object.assign(corps, { engines: corps.engines - engines, full: corps.full - full, lost: corps.lost - lost });
  addCorps(s, { ...made, engines, full, lost, cameFrom: corps.cameFrom, resting: corps.resting, cutOffTurns: corps.cutOffTurns, wins: corps.wins });
  return [];
}

/** The men go back to the people of the provinces they came from, whoever holds those now. Engines are lost. */
function disband(s: GameState, corps: Corps): Result {
  releaseMergers(s, corps);
  for (const [province, men] of homecoming(corps)) s.people[province] = (s.people[province] ?? 0) + men;
  rememberPeak(s);
  removeCorps(s, corps);
  return [];
}

/** Why the player cannot declare war on a country, or null. */
export function warProblem(s: GameState, on: number): Problem | null {
  if (!s.factions[on]?.alive || on === s.player) return 'badTarget';
  if (warBetween(s, s.player, on)) return 'atWar';
  if (allied(s, s.player, on)) return 'alreadyAllied';
  if (truceBetween(s, s.player, on)) return 'truce';
  return canDeclareWar(s, s.player, on) ? null : 'badTarget';
}

/** Why the player cannot offer an alliance, or null. */
export function allianceProblem(w: World, s: GameState, to: number): Problem | null {
  const { relations, maxAllies } = w.bundle.balance;
  if (!s.factions[to]?.alive || to === s.player) return 'badTarget';
  if (warBetween(s, s.player, to)) return 'atWar';
  if (allied(s, s.player, to)) return 'alreadyAllied';
  if (alliesOf(s, s.player).length >= maxAllies) return 'maxAllies';
  if (opinionOf(w, s, s.player, to) < relations.ally) return 'tooCold';
  const refusedAt = s.allianceAsked[to];
  return refusedAt !== undefined && s.turn < refusedAt + relations.allianceRetry ? 'tooSoon' : null;
}

function offerAlliance(w: World, s: GameState, to: number): Result {
  const problem = allianceProblem(w, s, to);
  if (problem) return problem;
  const accepted = random(s) < w.rules.relations.allianceChance(w, s, s.player, to).chance;
  if (accepted) ally(w, s, s.player, to);
  if (!accepted) s.allianceAsked[to] = s.turn;
  settle(w, s);
  return [{ type: 'allied', by: s.player, with: to, accepted }];
}

function endAlliance(w: World, s: GameState, other: number): Result {
  if (!allied(s, s.player, other)) return 'notAllied';
  const event = breakAlliance(w, s, s.player, other);
  settle(w, s);
  return [event];
}

function stopEffort(s: GameState, on: number): Result {
  const running = s.efforts.find(({ from, to }) => from === s.player && to === on);
  if (!running) return 'notActing';
  s.efforts = s.efforts.filter((effort) => effort !== running);
  return [];
}

/** Why the player cannot ask for a ceasefire, or null. */
export function ceasefireProblem(s: GameState, to: number): Problem | null {
  if (!warBetween(s, s.player, to)) return 'notAtWar';
  return recentlyRefused(s, s.player, to) ? 'tooSoon' : null;
}

function answerCeasefire(w: World, s: GameState, from: number, accept: boolean): Result {
  if (!s.ceasefireOffers.includes(from)) return 'noOffer';
  return accept ? acceptCeasefire(w, s, from, s.player) : refuseCeasefire(w, s, from, s.player);
}

function demandPeace(w: World, s: GameState, from: number, demand: Demand): Result {
  const war = warBetween(s, s.player, from);
  if (!war) return 'notAtWar';
  return demandProblem(w, s, war, s.player, demand) ?? signPeace(w, s, war, s.player, demand);
}

/** Whether the player controls a province, as its owner or as an occupier. */
export const isHeld = (s: GameState, province: number): boolean => holderOf(s, province) === s.player + 1;

/** What a country may build in a province, whether or not it stands there already. */
export function buildableAt({ bundle: { balance } }: World, s: GameState, faction: number, province: number): string[] {
  if (holderOf(s, province) !== faction + 1) return [];
  return isHome(s, faction, province) ? balance.buildable : balance.buildableOccupied;
}

/** Why a country cannot build something in a province, or null. */
export function buildProblem(w: World, s: GameState, faction: number, province: number, building: string): Problem | null {
  const present = s.buildings[province];
  const country = s.factions[faction];
  if (!present || !country || holderOf(s, province) !== faction + 1) return 'notYours';
  const plan = w.bundle.balance.construction[building];
  if (!plan || !buildableAt(w, s, faction, province).includes(building)) return 'notBuildable';
  if (present.includes(building)) return 'alreadyBuilt';
  if (plan.needs !== null && !present.includes(plan.needs)) return 'needsBuilding';
  if (country.builtTurn === s.turn) return 'oncePerTurn';
  return plan.price > country.money ? 'noMoney' : null;
}

/** Builds and pays when nothing stands in the way. The computer builds with it as well. */
export function construct(w: World, s: GameState, faction: number, province: number, building: string): Problem | null {
  const problem = buildProblem(w, s, faction, province, building);
  const country = s.factions[faction];
  if (problem || !country) return problem;
  const { buildings, combat, construction } = w.bundle.balance;
  s.buildings[province]?.push(building);
  country.builtTurn = s.turn;
  country.money -= construction[building]?.price ?? 0;
  if (building !== buildings.wall) return null;
  // A new wall starts low and grows like a repair.
  s.wall[province] = combat.wallRepair;
  s.repairing[province] = true;
  return null;
}

function toggleRepair(w: World, s: GameState, province: number): Result {
  if (!isHeld(s, province)) return 'notYours';
  const damaged = s.buildings[province]?.includes(w.bundle.balance.buildings.wall) && (s.wall[province] ?? 0) < 100;
  if (!damaged) return 'notDamaged';
  s.repairing[province] = !s.repairing[province];
  return [];
}

function carryOut(w: World, s: GameState, command: Command): Result {
  switch (command.type) {
    case 'order': return withCorps(s, command.corps, (corps) => giveOrder(w, s, corps, command.order));
    case 'clearOrder': return withCorps(s, command.corps, (corps) => { releaseMergers(s, corps); corps.order = null; return []; });
    case 'split': return withCorps(s, command.corps, (corps) => split(w, s, corps));
    case 'disband': return withCorps(s, command.corps, (corps) => disband(s, corps));
    case 'raise': return raiseCorps(w, s, s.player, command.province, command.kind, command.men) ?? [];
    case 'declareWar': return warProblem(s, command.on) ?? declareWar(w, s, s.player, command.on);
    case 'offerAlliance': return offerAlliance(w, s, command.to);
    case 'endAlliance': return endAlliance(w, s, command.with);
    case 'effort': return startEffort(w, s, s.player, command.on, command.kind) ?? [];
    case 'stopEffort': return stopEffort(s, command.on);
    case 'proposeCeasefire': return ceasefireProblem(s, command.to) ?? proposeCeasefire(w, s, s.player, command.to);
    case 'answerCeasefire': return answerCeasefire(w, s, command.from, command.accept);
    case 'demandPeace': return demandPeace(w, s, command.from, command.demand);
    case 'build': return construct(w, s, s.player, command.province, command.building) ?? [];
    case 'toggleRepair': return toggleRepair(w, s, command.province);
  }
}

/** Carries out one command on a copy. When it is refused, `state` is the one that was given. */
export function applyCommand(world: World, state: GameState, command: Command): { state: GameState; events: TurnEvent[]; problem: Problem | null } {
  if (state.outcome) return { state, events: [], problem: 'gameOver' };
  const s = structuredClone(state);
  const result = carryOut(world, s, command);
  if (typeof result === 'string') return { state, events: [], problem: result };
  // Allies plan around what the player does.
  world.rules.ai.joinPlayer(world, s);
  return { state: s, events: [...result, ...judge(s)], problem: null };
}
