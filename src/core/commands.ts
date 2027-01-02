import { startAnnexation, type AnnexProblem } from './annex.ts';
import { assimilate, assimilateAll, stopAssimilation, type AssimilationProblem } from './assimilation.ts';
import { bombardProblem, type BombardProblem } from './bombard.ts';
import { answerCall, callAllies, callProblem, openCalls, type CallProblem } from './calls.ts';
import { allied, friendly, headOf, isHelping, lordOf, punishmentBetween, recentlyRefused, truceBetween, warBetween } from './diplomacy.ts';
import { rememberPeak, taxWait } from './economy.ts';
import { attackable, canCapture, heldByFriend, routeOf } from './march.ts';
import type { TaxLevel } from './packs/types.ts';
import { canDeclareWar, declareWar, demandProblem, settle, signPeace, type DemandProblem } from './peace.ts';
import { hasMaxCorps, raiseCorps, reinforce, type RaiseProblem, type ReinforceKind, type ReinforceProblem } from './recruit.ts';
import { breakAlliance, offerPact, opinionOf, pactProblem, startEffort, stopAnnexations, type EffortProblem, type PactProblem } from './relations.ts';
import { renew, renewProblem, type RenewProblem } from './renewal.ts';
import type { World } from './rules.ts';
import { concludeParley, isOpen, mayVote } from './council.ts';
import { agree, proposeCeasefire, proposeTerms, refuseCeasefire, signProblem, termsProblem, type TermsProblem } from './settlement.ts';
import { hasTicket } from './tickets.ts';
import { persuade, pledge, type VoteProblem } from './vote.ts';
import { addCorps, holderOf, homecoming, isSea, menOf, newCorps, removeCorps, type Corps, type CorpsKind, type Demand, type Effort, type GameState, type Order, type Terms, type TurnEvent, type Unit } from './state.ts';
import { judge } from './turn.ts';
import { askVassal, release, vassalProblem, type VassalProblem } from './vassals.ts';
import { buildAll, cancelWork, construct, setAutoRepair, type WorkProblem } from './works.ts';

/** Everything the player can do between two turns. Provinces and factions are indexes. */
export type Command =
  | { type: 'order'; corps: number; order: Order }
  | { type: 'clearOrder'; corps: number }
  | { type: 'split'; corps: number }
  | { type: 'disband'; corps: number }
  | { type: 'raise'; province: number; kind: CorpsKind; men: number }
  | { type: 'reinforce'; corps: number; kind: ReinforceKind; men: number }
  /** `call`: the allies that are asked to join at once. */
  | { type: 'declareWar'; on: number; call?: readonly number[] }
  | { type: 'callAllies'; on: number; allies: readonly number[] }
  | { type: 'answerCall'; from: number; on: number; accept: boolean }
  | { type: 'offerAlliance'; to: number }
  | { type: 'endAlliance'; with: number }
  | { type: 'askVassal'; to: number }
  | { type: 'releaseVassal'; vassal: number }
  /** Begins or gives up buying a country. */
  | { type: 'annex'; of: number; provinces: number[] }
  | { type: 'stopAnnex'; of: number }
  /** Wins over a province that has voted against joining, for money or for buildings. */
  | { type: 'persuade' | 'pledge'; province: number }
  | { type: 'effort'; on: number; kind: Effort['kind'] }
  | { type: 'stopEffort'; on: number }
  | { type: 'proposeCeasefire'; to: number }
  | { type: 'renew'; with: number }
  /** Peace for land and money before the war is won; `terms` as the player sees them. */
  | { type: 'negotiate'; to: number; terms: Terms }
  | { type: 'answerCeasefire'; from: number; accept: boolean }
  /** What the player thinks of a peace a country it helps wants. A demand does not ask for `accept`; `terms` and `demand` share anew, as seen by `by`. */
  | { type: 'answerParley'; by: number; on: number; accept: boolean; terms?: Terms; demand?: Demand }
  | { type: 'demandPeace'; from: number; demand: Demand }
  | { type: 'build'; province: number; building: string }
  | { type: 'cancelBuild'; province: number }
  | { type: 'buildAll'; building: string }
  | { type: 'setTax'; level: TaxLevel }
  | { type: 'assimilate' | 'stopAssimilation'; province: number }
  | { type: 'assimilateAll' }
  | { type: 'toggleRepair'; province: number }
  | { type: 'setAutoRepair'; isOn: boolean };

/** Why a command was refused, for the interface to put into words. */
export type Problem =
  | DemandProblem | 'gameOver' | 'noCorps' | 'engaged' | 'badTarget' | 'friendly' | 'notFriendly' | 'needsWar' | 'noRoute' | 'atSea' | 'hasEngines' | 'tooFew' | 'tooFewToAttack' | 'notYours'
  | RaiseProblem | ReinforceProblem | BombardProblem | 'atWar' | 'notAtWar' | 'truce' | 'allysVassal' | 'notAllied' | PactProblem | VassalProblem | AnnexProblem | VoteProblem | 'notAnnexing'
  | CallProblem | 'helping' | 'punishingTogether' | EffortProblem | TermsProblem | RenewProblem | WorkProblem | AssimilationProblem | 'notActing' | 'tooSoon' | 'noOffer' | 'notDamaged' | 'taxKept' | 'noTicket';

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
  if (w.graph.ways[order.to] === undefined) return 'badTarget';
  const [ours, isZone] = [heldByFriend(s, corps.faction, order.to), isSea(s, order.to)];
  if (order.type === 'attack') {
    if (isZone) return 'badTarget';
    if (corps.engines > 0) return 'hasEngines';
    if (!canCapture(w, corps)) return 'tooFewToAttack';
    if (ours) return 'friendly';
    if (!attackable(s, corps.faction, order.to)) return 'needsWar';
  }
  if (order.type === 'move') {
    if (order.to === corps.at) return 'badTarget';
    if (!ours && !isZone) return 'notFriendly';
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
  const [engines, full, lost, raised] = [corps.engines, corps.full, corps.lost, corps.raised].map((all) => Math.floor(all / 2)) as [number, number, number, number];
  Object.assign(corps, { engines: corps.engines - engines, full: corps.full - full, lost: corps.lost - lost, raised: corps.raised - raised });
  addCorps(s, { ...made, engines, full, lost, raised, cameFrom: corps.cameFrom, resting: corps.resting, cutOffTurns: corps.cutOffTurns, wins: corps.wins });
  return [];
}

/** For the whole country. Only the level at the end of the turn counts, and that one stays for some turns. */
function setTax(w: World, s: GameState, level: TaxLevel): Result {
  if (taxWait(w, s, s.player, level) > 0) return 'taxKept';
  const country = s.factions[s.player];
  if (country) country.taxLevel = level;
  return [];
}

/** The men go back to the people of the provinces they came from, whoever holds those now. Engines are lost. */
function disband(s: GameState, corps: Corps): Result {
  if (isSea(s, corps.at)) return 'atSea';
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
  if (lordOf(s, on) === s.player) return 'ownVassal';
  if (allied(s, s.player, on)) return 'alreadyAllied';
  if (punishmentBetween(s, s.player, on)) return 'atWar';
  if (friendly(s, s.player, on)) return allied(s, s.player, headOf(s, on)) ? 'allysVassal' : 'punishingTogether';
  if (truceBetween(s, s.player, on)) return 'truce';
  if (isHelping(s, s.player, on)) return 'helping';
  return canDeclareWar(s, s.player, on) ? null : 'badTarget';
}

/** Those who cannot come are left out, unless nobody can. */
function callThem(w: World, s: GameState, on: number, allies: readonly number[]): Result {
  const problems = allies.map((to) => callProblem(w, s, s.player, to, on));
  if (problems.includes(null)) return callAllies(w, s, s.player, on, allies);
  return problems[0] ?? 'badTarget';
}

function answerThem(w: World, s: GameState, from: number, on: number, accept: boolean): Result {
  const isOpen = openCalls(s).some((call) => call.from === from && call.on === on);
  return isOpen ? answerCall(w, s, from, on, accept) : 'noOffer';
}

/** Why the player cannot offer an alliance, or null. */
export function allianceProblem(w: World, s: GameState, to: number): Problem | null {
  const problem = pactProblem(w, s, s.player, to);
  if (problem && problem !== 'noTicket') return problem;
  const refusedAt = s.allianceAsked[to];
  return refusedAt !== undefined && s.turn < refusedAt + w.bundle.balance.relations.allianceRetry ? 'tooSoon' : problem;
}

function offerAlliance(w: World, s: GameState, to: number): Result {
  const problem = allianceProblem(w, s, to);
  if (problem) return problem;
  const accepted = offerPact(w, s, s.player, to);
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

/** What the player can do about vassals and countries it annexes. */
export type RealmAct = 'askVassal' | 'releaseVassal' | 'stopAnnex';
/** Why the player cannot do it now, or null. */
export function realmProblem(w: World, s: GameState, act: RealmAct, on: number): Problem | null {
  switch (act) {
    case 'askVassal': return vassalProblem(w, s, s.player, on);
    case 'releaseVassal': return s.factions[on]?.alive && lordOf(s, on) === s.player ? null : 'notVassal';
    case 'stopAnnex': return s.annexations.some(({ by, of }) => by === s.player && of === on) ? null : 'notAnnexing';
  }
}
/** Countries whose purchase a command of the player would end, at once or because they would no longer like it enough. */
export function purchasesEnded(w: World, s: GameState, command: Command): number[] {
  const mine = s.annexations.filter(({ by }) => by === s.player);
  if (mine.length === 0) return [];
  const { state: after } = applyCommand(w, s, command);
  const isWarm = (state: GameState, of: number) => opinionOf(w, state, s.player, of) >= w.bundle.balance.vassals.annexAt;
  const goesOn = (of: number) => after.annexations.some((one) => one.by === s.player && one.of === of) && (isWarm(after, of) || !isWarm(s, of));
  return mine.map(({ of }) => of).filter((of) => !goesOn(of));
}

/** The command that carries it out. */
export function realmCommand(act: RealmAct, on: number): Command {
  switch (act) {
    case 'askVassal': return { type: act, to: on };
    case 'releaseVassal': return { type: act, vassal: on };
    default: return { type: act, of: on };
  }
}

function stopEffort(s: GameState, on: number): Result {
  const running = s.efforts.find(({ from, to }) => from === s.player && to === on);
  if (!running) return 'notActing';
  s.efforts = s.efforts.filter((effort) => effort !== running);
  return [];
}

/** Why the player cannot ask for a ceasefire, or null. */
export function ceasefireProblem(s: GameState, to: number): Problem | null {
  const war = warBetween(s, s.player, to);
  if (!war) return 'notAtWar';
  if (recentlyRefused(s, s.player, to)) return 'tooSoon';
  if (!mayVote(s, war, s.player)) return 'councilWait';
  return hasTicket(s, s.player) ? null : 'noTicket';
}

function answerCeasefire(w: World, s: GameState, from: number, accept: boolean): Result {
  const offer = s.peaceOffers.find((one) => one.from === from);
  if (!offer) return 'noOffer';
  if (!accept) return refuseCeasefire(w, s, from, s.player);
  // Money may have been spent and land lost or freed since it was made.
  const problem = offer.terms && signProblem(w, s, from, s.player, offer.terms);
  if (problem) return problem;
  const war = warBetween(s, from, s.player);
  if (war && !mayVote(s, war, s.player)) return 'councilWait';
  return agree(w, s, from, s.player, offer.terms);
}

function answerParley(w: World, s: GameState, { by, on, accept, terms, demand }: Extract<Command, { type: 'answerParley' }>): Result {
  const parley = s.parleys.find((one) => one.by === by && one.on === on);
  const war = warBetween(s, by, on);
  if (!parley || !war || !isOpen(s, parley)) return 'noOffer';
  if (parley.kind === 'demand') {
    if (!demand) return concludeParley(w, s, parley, true);
    // Men and vassals of the other country are its own business.
    const wish: Demand = { provinces: demand.provinces, money: demand.money, men: parley.demand?.men ?? 0, ...(parley.demand?.vassal ? { vassal: true } : {}), ...(demand.shares ? { shares: demand.shares } : {}) };
    return demandProblem(w, s, war, by, wish) ?? concludeParley(w, s, { ...parley, demand: wish }, true);
  }
  // What the enemy has offered can only be taken or left.
  const wish = accept && terms && parley.kind === 'terms' && !parley.isAnswer ? terms : parley.terms;
  const problem = accept && wish ? signProblem(w, s, by, on, wish) : null;
  return problem ?? concludeParley(w, s, { ...parley, terms: wish }, accept);
}

function demandPeace(w: World, s: GameState, from: number, demand: Demand): Result {
  const war = warBetween(s, s.player, from);
  if (!war) return 'notAtWar';
  return demandProblem(w, s, war, s.player, demand) ?? signPeace(w, s, war, s.player, demand);
}

/** Whether the player controls a province, as its owner or as an occupier. */
export const isHeld = (s: GameState, province: number): boolean => holderOf(s, province) === s.player + 1;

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
    case 'reinforce': return withCorps(s, command.corps, (corps) => reinforce(w, s, corps, command.kind, command.men) ?? []);
    case 'raise': return raiseCorps(w, s, s.player, command.province, command.kind, command.men) ?? [];
    case 'declareWar': return warProblem(s, command.on) ?? declareWar(w, s, s.player, command.on, command.call ?? []);
    case 'callAllies': return callThem(w, s, command.on, command.allies);
    case 'answerCall': return answerThem(w, s, command.from, command.on, command.accept);
    case 'offerAlliance': return offerAlliance(w, s, command.to);
    case 'endAlliance': return endAlliance(w, s, command.with);
    case 'askVassal': return realmProblem(w, s, 'askVassal', command.to) ?? askVassal(w, s, s.player, command.to);
    case 'releaseVassal': return realmProblem(w, s, 'releaseVassal', command.vassal) ?? release(w, s, s.player, command.vassal);
    case 'annex': return startAnnexation(w, s, s.player, command.of, command.provinces);
    case 'stopAnnex': return realmProblem(w, s, 'stopAnnex', command.of) ?? stopAnnexations(s, command.of, 'cancelled');
    case 'persuade': return persuade(w, s, s.player, command.province);
    case 'pledge': return pledge(w, s, s.player, command.province);
    case 'effort': return startEffort(w, s, s.player, command.on, command.kind) ?? [];
    case 'stopEffort': return stopEffort(s, command.on);
    case 'proposeCeasefire': return ceasefireProblem(s, command.to) ?? proposeCeasefire(w, s, s.player, command.to);
    case 'renew': return renewProblem(w, s, s.player, command.with) ?? renew(w, s, s.player, command.with);
    case 'negotiate': return termsProblem(w, s, s.player, command.to, command.terms) ?? proposeTerms(w, s, s.player, command.to, command.terms);
    case 'answerCeasefire': return answerCeasefire(w, s, command.from, command.accept);
    case 'answerParley': return answerParley(w, s, command);
    case 'demandPeace': return demandPeace(w, s, command.from, command.demand);
    case 'build': return construct(w, s, s.player, command.province, command.building) ?? [];
    case 'cancelBuild': return cancelWork(s, s.player, command.province) ?? [];
    case 'setTax': return setTax(w, s, command.level);
    case 'buildAll': return buildAll(w, s, s.player, command.building) ?? [];
    case 'assimilate': return assimilate(w, s, s.player, command.province) ?? [];
    case 'stopAssimilation': return stopAssimilation(s, s.player, command.province) ?? [];
    case 'assimilateAll': return assimilateAll(w, s, s.player) ?? [];
    case 'toggleRepair': return toggleRepair(w, s, command.province);
    case 'setAutoRepair': setAutoRepair(w, s, command.isOn); return [];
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
