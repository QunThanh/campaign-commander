import { assimilate, isWorthAssimilating } from '../../../src/core/assimilation.ts';
import { enemiesOf, fightersOf, friendly, friendsOf, helpedBy, hostile, lordOf, warBetween } from '../../../src/core/diplomacy.ts';
import { bombardTargets } from '../../../src/core/bombard.ts';
import { sendHome, taxWait, wagesOf } from '../../../src/core/economy.ts';
import { attackable, canCapture, enemyAt, heldByFriend, nearest, planOf, routeOf } from '../../../src/core/march.ts';
import { canDeclareWar, connectedOf, declareWar, demandProblem, priceOf, provincesOf, signPeace } from '../../../src/core/peace.ts';
import { random, randomIndex } from '../../../src/core/random.ts';
import { corpsLimit, isHome, raiseCorps, reinforce, roomIn } from '../../../src/core/recruit.ts';
import { borderingFactions, isFriend, isHated, startEffort } from '../../../src/core/relations.ts';
import type { TaxLevel } from '../../../src/core/packs/types.ts';
import { totalOf, type Rules, type World } from '../../../src/core/rules.ts';
import { corpsAt, holderOf, isSea, menOf, withCorpsIndex, type Corps, type CorpsKind, type Demand, type Effort, type GameState, type Order, type Share, type Terms, type TurnEvent, type War } from '../../../src/core/state.ts';
import { needsPlayer, openParley } from '../../../src/core/council.ts';
import { isTheirs, pointsOf } from '../../../src/core/spoils.ts';
import { heldFrom, leadOf, partyOf, proposeCeasefire, proposeTerms, receiverOf } from '../../../src/core/settlement.ts';
import { construct } from '../../../src/core/works.ts';
import { affordable, buildingPlans, facesWalls, homesOf, purses, RESERVE_TURNS, spendable, wageOfNew, type Purse } from './lib/budget.ts';
import { answerVotes, court, courted, renewPacts } from './lib/court.ts';
import { embarks, fleetRoom, landingFor, portsOf, seaOrder } from './lib/fleet.ts';
import { meansOf, strengthOf } from './peace.ts';

// How much stronger than the defence an attacker wants to be.
const AGAINST_ENEMY = 1.1;
const AGAINST_UNOWNED = 1.3;
const ALLY_ALONE = 1.25;
const ALLY_WITH_PLAYER = 0.9;
/** A country that cannot pay sends no larger share of its men home in one turn. */
const MOST_SENT_HOME = 0.5;
/** Chance that a lord uses an opening on a given turn. */
const ATTACK_CHANCE = 0.4;

const FIRST_WAR_AFTER = 4;
const MAX_WARS_OF_PLAYER = 2;
const WAR_CHANCE = 0.18;
/** A country this many times weaker than the player thinks about giving up. */
const HOPELESS = 2;
const CEASEFIRE_CHANCE = 0.25;
/** Chance on a given turn that it offers the player peace, or asks another country for land. */
const OFFER_CHANCE = 0.1;
/** Turns a war has to last before a country of the computer talks of peace. */
const FOUGHT_ENOUGH = 10;
/** Points it has to be ahead by before it asks for land. */
const WORTH_ASKING = 3;

/** Men the computer must be able to call up and pay in a province before it makes a corps of them. It takes all it can feed. */
const WORTH_A_CORPS = 1000;
/** It does not call up fewer men than this to fill up a corps. */
const WORTH_FILLING = 300;
/** Corps with fewer men join others of their kind. */
const TOO_WEAK = 1000;
/** A corps with a smaller part of its full strength goes home to recover. */
const WORN_OUT = 0.5;

/** Wages take no more than this share of the income after new men have been called up. */
const WAGE_SHARE = 0.4;
/** Men it must be able to raise before two of its corps make room for a new one. */
const WORTH_MERGING = 2000;

/** Above this the people can bear high taxes for a war; at the lower one they need to be left alone. */
const CONTENT = 70;
const RESTLESS = 55;

/** Turns of income after which it stops saving. */
const SAVED_TURNS = 10;

/** Chance that a lord starts to provoke, or to court, a neighbour on a given turn. */
const PROVOKE_CHANCE = 0.12;
const IMPROVE_CHANCE = 0.04;

const DEFEND: Order = { type: 'defend' };

/** How many times stronger the attackers are than what holds the province. */
const odds = (w: World, s: GameState, attackers: Corps[], province: number): number =>
  w.rules.combat.attackPower(w, s, attackers, province) / Math.max(1, w.rules.combat.defencePower(w, s, province, attackers.map(({ faction }) => faction)));

/** The neighbour that is easiest to take among those that fit. */
function easiest(w: World, s: GameState, corps: Corps, fits: (province: number) => boolean): { province: number; odds: number } | null {
  if (!canCapture(w, corps)) return null;
  const targets = (w.graph.neighbours[corps.at] ?? []).filter((next) => fits(next) && attackable(s, corps.faction, next));
  const rated = targets.map((province) => ({ province, odds: odds(w, s, [corps], province) }));
  return rated.sort((a, b) => b.odds - a.odds || a.province - b.province)[0] ?? null;
}

/** The corps with the lowest number stays in the capital, or goes back to it. */
function guardCapital(w: World, s: GameState, corps: Corps): Order {
  const capital = s.factions[corps.faction]?.capital ?? corps.at;
  if (corps.at === capital) return { ...DEFEND };
  const isOurs = heldByFriend(s, corps.faction, capital);
  if (isOurs) return routeOf(w, s, corps, capital) ? { type: 'move', to: capital } : { ...DEFEND };
  const retake = easiest(w, s, corps, (province) => province === capital);
  return retake && retake.odds > AGAINST_ENEMY ? { type: 'attack', to: capital } : { ...DEFEND };
}

/** A weaker enemy corps passing through the country, here or next door. */
function intruder(w: World, s: GameState, corps: Corps): Corps | undefined {
  const places = [corps.at, ...(w.graph.neighbours[corps.at] ?? [])].filter((place) => holderOf(s, place) === corps.faction + 1);
  return places.flatMap((place) => [...corpsAt(s, place)]).find((other) => hostile(s, other.faction, corps.faction) && w.rules.combat.fieldPower(w, s, [other]) < menOf(corps));
}

/** A country needs engines when an enemy has walls and it has none yet. */
function needsSiege(s: GameState, faction: number): boolean {
  if (s.corps.some((corps) => corps.faction === faction && corps.engines > 0)) return false;
  return facesWalls(s, faction);
}

/** What the computer would like to raise in a province, the best first. */
function kindsFor(w: World, s: GameState, faction: number, province: number): CorpsKind[] {
  const has = (kind: CorpsKind) => {
    const building = w.rules.recruit.needs(w, kind);
    return building === null || (s.buildings[province]?.includes(building) ?? false);
  };
  return [...(has('siege') && needsSiege(s, faction) ? ['siege' as const] : []), ...(has('cavalry') ? ['cavalry' as const] : []), 'infantry'];
}

/** The corps a province can give for the money there is, or null. Chieftains need none and take all the people. */
function newCorpsFor(w: World, s: GameState, faction: number, province: number, purse: Purse): { kind: CorpsKind; men: number } | null {
  const isFree = s.factions[faction]?.kind === 'chieftain';
  const most = (kind: CorpsKind) => (isFree ? w.rules.recruit.available(w, s, province) : affordable(w, s, purse, province, kind, WAGE_SHARE));
  for (const kind of kindsFor(w, s, faction, province)) {
    const men = most(kind);
    if (men >= WORTH_A_CORPS) return { kind, men };
  }
  return null;
}

/** Corps of lords that lack men get them where they stand, if that is at home. What it costs leaves the purses. */
function fillUp(w: World, s: GameState, money: readonly Purse[], fits: (faction: number) => boolean): void {
  for (const corps of s.corps) {
    const { faction, at } = corps;
    const [purse, room] = [money[faction], roomIn(corps)];
    if (!purse || room < WORTH_FILLING || !fits(faction) || !isHome(s, faction, at)) continue;
    const men = affordable(w, s, purse, at, 'infantry', WAGE_SHARE, room);
    if (men < WORTH_FILLING) continue;
    const [wage, before] = [wageOfNew(w, s, at, 'infantry', men), s.factions[faction]?.money ?? 0];
    if (reinforce(w, s, corps, 'infantry', men) !== null) continue;
    purse.wages += wage;
    purse.money -= before - (s.factions[faction]?.money ?? 0);
  }
}

/** Who may still go to sea this turn. */
interface Fleet {
  hasRoom: (faction: number) => boolean;
  /** Lets a corps embark only while there is room for it, and counts it. Everybody else gets the order as it is. */
  keep: (corps: Corps, order: Order) => Order;
}

/** An enemy coast that can be taken over the sea. */
function goAshore(w: World, s: GameState, corps: Corps, fleet: Fleet): Order | null {
  const landing = fleet.hasRoom(corps.faction) ? landingFor(w, s, corps) : null;
  return landing && { type: 'attack', to: landing.province };
}

function fleetOf(w: World, s: GameState): Fleet {
  const [room, ports] = [fleetRoom(w, s), portsOf(w, s)];
  const hasRoom = (faction: number) => ports[faction] === true && (room[faction] ?? 0) > 0;
  const keep = (corps: Corps, order: Order): Order => {
    const { faction } = corps;
    if (!ports[faction] || !embarks(w, s, corps, order)) return order;
    if (!hasRoom(faction)) return { ...DEFEND };
    room[faction] = (room[faction] ?? 0) - 1;
    return order;
  };
  return { hasRoom, keep };
}

const countOf = (list: readonly number[]): Map<number, number> => list.reduce((counted, one) => counted.set(one, (counted.get(one) ?? 0) + 1), new Map<number, number>());

function takeUnowned(w: World, s: GameState, corps: Corps): Order | null {
  const target = easiest(w, s, corps, (province) => holderOf(s, province) === 0);
  return target && target.odds > AGAINST_UNOWNED ? { type: 'attack', to: target.province } : null;
}

/** Walls the engines can reach: the capital of an enemy first, then the closest. */
function batter(w: World, s: GameState, corps: Corps): Order | null {
  const targets = bombardTargets(w, s, corps);
  const to = targets.find((province) => s.factions[holderOf(s, province) - 1]?.capital === province) ?? targets[0];
  return to === undefined ? null : { type: 'bombard', to };
}

/** Engines fire at what they can reach, or go where they can reach something. */
function siegeOrder(w: World, s: GameState, corps: Corps): Order {
  const shot = batter(w, s, corps);
  if (shot) return shot;
  const isOpen = (province: number) => heldByFriend(s, corps.faction, province) && !enemyAt(s, corps.faction, province);
  const to = nearest(w, corps.at, isOpen, (at) => bombardTargets(w, s, { ...corps, at }).length > 0);
  return to === undefined ? { ...DEFEND } : { type: 'move', to };
}

/** What a corps does whatever the others plan: engines go to the walls, the weak join each other, the worn out rest at home. */
function ownNeeds(w: World, s: GameState, corps: Corps): Order | null {
  if (corps.engines > 0) return siegeOrder(w, s, corps);
  if (menOf(corps) < TOO_WEAK) {
    const mate = corpsAt(s, corps.at).find((other) =>
      other.id < corps.id && other.faction === corps.faction && other.engines === 0 && !other.engaged && other.order?.type !== 'merge' && menOf(other) < TOO_WEAK);
    if (mate) mate.order = { ...DEFEND };
    if (mate) return { type: 'merge', into: mate.id };
  }
  if (menOf(corps) >= corps.full * WORN_OUT) return null;
  if (isHome(s, corps.faction, corps.at)) return { ...DEFEND };
  const home = nearest(w, corps.at, (province) => heldByFriend(s, corps.faction, province) && !enemyAt(s, corps.faction, province), (province) => isHome(s, corps.faction, province));
  return home === undefined ? null : { type: 'move', to: home };
}

const isThreatened = (w: World, s: GameState, corps: Corps): boolean =>
  (w.graph.neighbours[corps.at] ?? []).some((next) => corpsAt(s, next).some((other) => hostile(s, other.faction, corps.faction)));

/** The guard of a capital fires as well while no enemy is near. */
function guardOrder(w: World, s: GameState, corps: Corps): Order {
  const order = guardCapital(w, s, corps);
  return (order.type === 'defend' && !isThreatened(w, s, corps) ? batter(w, s, corps) : null) ?? order;
}

/**
 * Lords who have as many corps as they may but money and people for another one let their two smallest become one.
 * Gives the smaller one the way to the other, which waits. Not the guard of the capital, and not next to an enemy.
 */
function roomMakers(w: World, s: GameState, guarding: ReadonlySet<number>, factions: readonly number[]): Map<number, Order> {
  const land = countOf(s.owner);
  const has = countOf(s.corps.map(({ faction }) => faction));
  const full = new Set(factions.filter((faction) => s.factions[faction]?.kind === 'major' && (has.get(faction) ?? 0) >= corpsLimit(w, land.get(faction + 1) ?? 0)));
  const orders = new Map<number, Order>();
  if (full.size === 0) return orders;

  const sources = new Map<number, { province: number; men: number }>();
  s.owner.forEach((owner, province) => {
    if (!full.has(owner - 1) || !w.rules.recruit.isOpen(w, s, province) || w.rules.stability.isRioting(w, s, province)) return;
    const men = w.rules.recruit.available(w, s, province);
    if (men > (sources.get(owner - 1)?.men ?? 0)) sources.set(owner - 1, { province, men });
  });
  const money = purses(w, s);
  for (const [faction, { province, men }] of sources) {
    const purse = money[faction];
    if (!purse || men < WORTH_MERGING || affordable(w, s, purse, province, 'infantry', WAGE_SHARE) < WORTH_MERGING) continue;
    const [small, large] = s.corps.filter((one) => one.faction === faction && one.engines === 0 && !one.engaged && !guarding.has(one.id) && !isSea(s, one.at)).sort((a, b) => menOf(a) - menOf(b) || b.id - a.id);
    if (!small || !large || isThreatened(w, s, small) || isThreatened(w, s, large) || !isHome(s, faction, large.at)) continue;
    if (small.at !== large.at && !routeOf(w, s, small, large.at)) continue;
    orders.set(large.id, { ...DEFEND });
    orders.set(small.id, small.at === large.at ? { type: 'merge', into: large.id } : { type: 'move', to: large.at });
  }
  return orders;
}

function lordOrder(w: World, s: GameState, corps: Corps, isGuard: boolean, fleet: Fleet): Order {
  if (isSea(s, corps.at)) return seaOrder(w, s, corps);
  if (s.factions[corps.faction]?.kind === 'chieftain') return { ...DEFEND };
  const needs = ownNeeds(w, s, corps);
  if (needs) return needs;
  if (isGuard) return guardOrder(w, s, corps);
  const prey = intruder(w, s, corps);
  if (prey) return prey.at === corps.at ? { ...DEFEND } : { type: 'move', to: prey.at };
  const target = easiest(w, s, corps, (province) => holderOf(s, province) !== 0);
  if (target && target.odds > AGAINST_ENEMY && random(s) < ATTACK_CHANCE) return { type: 'attack', to: target.province };
  return batter(w, s, corps) ?? goAshore(w, s, corps, fleet) ?? (target ? null : takeUnowned(w, s, corps)) ?? { ...DEFEND };
}

/** Player corps and others of its side that reach a province this turn to attack it. */
const attackersOf = (w: World, s: GameState, province: number): Corps[] =>
  s.corps.filter((corps) => corps.order?.type === 'attack' && corps.order.to === province && friendly(s, corps.faction, s.player) && planOf(w, s, corps)?.turns === 1);

/** `before` is what the corps was told last: at sea it goes on with that. */
function allyOrder(w: World, s: GameState, corps: Corps, isGuard: boolean, fleet: Fleet, before: Order | null): Order {
  if (isSea(s, corps.at)) return seaOrder(w, s, { ...corps, order: before });
  if (s.factions[corps.faction]?.kind === 'chieftain') return { ...DEFEND };
  const needs = ownNeeds(w, s, corps);
  if (needs) return needs;
  const fronts = (canCapture(w, corps) ? (w.graph.neighbours[corps.at] ?? []) : []).filter((next) => holderOf(s, next) !== 0 && attackable(s, corps.faction, next));
  const shared = fronts.find((province) => {
    const others = attackersOf(w, s, province);
    return others.some((other) => other.faction === s.player) && odds(w, s, [...others, corps], province) > ALLY_WITH_PLAYER;
  });
  if (shared !== undefined) return { type: 'attack', to: shared };
  if (isGuard) return guardOrder(w, s, corps);
  const alone = fronts.find((province) => odds(w, s, [corps], province) > ALLY_ALONE);
  if (alone !== undefined) return { type: 'attack', to: alone };
  return batter(w, s, corps) ?? goAshore(w, s, corps, fleet) ?? (fronts.length === 0 ? takeUnowned(w, s, corps) : null) ?? { ...DEFEND };
}

/** Ids of the corps with the lowest number of every faction, without those that have engines. */
function guards(s: GameState): Set<number> {
  const lowest = new Map<number, Corps>();
  for (const corps of s.corps) if (corps.engines === 0 && corps.number < (lowest.get(corps.faction)?.number ?? Infinity)) lowest.set(corps.faction, corps);
  return new Set([...lowest.values()].map((corps) => corps.id));
}

// ---------- Peace and war ----------

/** Less than demandProblem() forgives, so the demand always stays possible. */
const ROUNDING = 1e-7;

/** As much land as the points buy: the capital first, then the provinces with most points. What is left buys money. With `vassal` that is paid for first. `first` is what a helper gets before it. */
export function bestDemand(w: World, s: GameState, war: War, winner: number, vassal = false, first?: Share): Demand {
  const loser = war.sides[0] === winner ? war.sides[1] : war.sides[0];
  const capital = s.factions[loser]?.capital;
  const price = (province: number) => w.rules.peace.landPrice(w, war, loser, province);
  const ranked = s.owner.flatMap((owner, province) => (owner === loser + 1 ? [province] : []))
    .sort((a, b) => Number(b === capital) - Number(a === capital) || price(b) - price(a) || a - b);
  let demand: Demand = { provinces: [], men: 0, money: 0, ...(vassal ? { vassal } : {}), ...(first ? { shares: [first] } : {}) };
  for (;;) {
    const next = ranked.map((province) => ({ ...demand, provinces: [...demand.provinces, province] }))
      .find((more) => !demand.provinces.includes(more.provinces.at(-1) as number) && demandProblem(w, s, war, winner, more) === null);
    if (!next) break;
    demand = next;
  }
  const left = w.rules.peace.score(w, s, war, winner).points - priceOf(w, s, war, winner, demand);
  return { ...demand, money: Math.max(0, Math.min((s.factions[loser]?.money ?? 0) - (first?.money ?? 0), Math.floor(left * w.rules.peace.moneyPerPoint(w) + ROUNDING))) };
}

/** The same for a helper: the best provinces that are left, then money. `most`: how many provinces it may take. */
function bestShare(w: World, s: GameState, war: War, faction: number, loser: number, taken: ReadonlySet<number>, moneyLeft: number, most: number): Share {
  const price = (province: number) => w.rules.peace.landPrice(w, war, loser, province);
  const open = provincesOf(s, loser).filter((province) => !taken.has(province) && isTheirs(s, war, loser, province)).sort((a, b) => price(b) - price(a) || a - b);
  const provinces: number[] = [];
  let left = pointsOf(w, s, war, faction);
  while (provinces.length < most) {
    const next = open.find((province) => !provinces.includes(province) && price(province) <= left && connectedOf(w, s, faction, [...provinces, province]).length > provinces.length);
    if (next === undefined) break;
    provinces.push(next);
    left -= price(next);
  }
  return { faction, provinces, money: Math.max(0, Math.min(Math.floor(moneyLeft), Math.floor(left * w.rules.peace.moneyPerPoint(w) + ROUNDING))) };
}

/** Everybody chooses out of what those before it have left: the player first, then those with most points. */
function divide(w: World, s: GameState, war: War, winner: number, demand: Demand): Share[] {
  const side = war.sides[0] === winner ? 0 : 1;
  const loser = war.sides[side === 0 ? 1 : 0];
  const given = demand.shares ?? [];
  const taken = new Set([...demand.provinces, ...given.flatMap(({ provinces }) => provinces)]);
  const points = new Map(helpedBy(s, war, side).filter((one) => !given.some(({ faction }) => faction === one)).map((faction) => [faction, pointsOf(w, s, war, faction)]));
  const order = [...points.keys()].sort((a, b) => Number(b === s.player) - Number(a === s.player) || (points.get(b) ?? 0) - (points.get(a) ?? 0) || a - b);
  let moneyLeft = Math.max(0, s.factions[loser]?.money ?? 0) - given.reduce((sum, { money }) => sum + money, demand.money);
  return order.map((faction) => {
    // A country that has to obey keeps something to live on.
    const most = provincesOf(s, loser).length - taken.size - Number(demand.vassal === true);
    const share = bestShare(w, s, war, faction, loser, taken, moneyLeft, most);
    for (const province of share.provinces) taken.add(province);
    moneyLeft -= share.money;
    return share;
  });
}

function claims(w: World, s: GameState, war: War, winner: number, first?: Share): Demand {
  const [side, loser] = war.sides[0] === winner ? [0, war.sides[1]] as const : [1, war.sides[0]] as const;
  const money = Math.max(0, s.factions[loser]?.money ?? 0);
  const isHelped = helpedBy(s, war, side).includes(s.player);
  const own = bestDemand(w, s, war, winner, false, isHelped ? first ?? bestShare(w, s, war, s.player, loser, new Set(), money, Infinity) : undefined);
  const shares = [...(own.shares ?? []), ...divide(w, s, war, winner, own)];
  return shares.length > 0 ? { ...own, shares } : own;
}

function demandLand(w: World, s: GameState): TurnEvent[] {
  const events: TurnEvent[] = [];
  for (const war of [...s.wars]) for (const winner of war.sides) {
    if (winner === s.player || !s.wars.includes(war)) continue;
    const { progress } = w.rules.peace.score(w, s, war, winner);
    if (progress < w.bundle.balance.peace.demandAt) continue;
    const demand = claims(w, s, war, winner);
    // Without anything to gain it fights on until there is nothing left to win either.
    if (progress < 1 && ![demand, ...(demand.shares ?? [])].some(({ provinces }) => provinces.length > 0)) continue;
    if (needsPlayer(s, war, winner)) {
      openParley(s, { by: winner, on: war.sides[0] === winner ? war.sides[1] : war.sides[0], kind: 'demand', terms: null, demand, isAnswer: false });
      continue;
    }
    events.push(...signPeace(w, s, war, winner, demand));
  }
  return events;
}

/**
 * The land `by` asks for, out of what it occupies, or gives when it is `isGivingIn`, out of what the other side occupies:
 * the best provinces, worth no more than one side is ahead of the other. Null when there is nothing to ask for or to give.
 */
export function bestTerms(w: World, s: GameState, war: War, by: number, isGivingIn: boolean): Terms | null {
  const other = war.sides[0] === by ? war.sides[1] : war.sides[0];
  const lead = leadOf(w, s, war, by);
  if (!isGivingIn && lead < WORTH_ASKING) return null;
  const [taker, loser, limit] = isGivingIn ? [other, by, -lead] : [by, other, lead];
  // Whoever helps gets no more than it has earned.
  const budgets = new Map(partyOf(s, war, taker).slice(1).map((faction) => [faction, pointsOf(w, s, war, faction)]));
  const price = (province: number) => w.rules.peace.landPrice(w, war, loser, province);
  const chosen: number[] = [];
  const most = provincesOf(s, loser).length - 1;
  let left = limit + ROUNDING;
  for (const province of heldFrom(s, war, loser).sort((a, b) => price(b) - price(a) || a - b)) {
    const [receiver, cost] = [receiverOf(s, province), price(province)];
    if (cost > left || chosen.length >= most || cost > (budgets.get(receiver) ?? Infinity)) continue;
    chosen.push(province);
    if (budgets.has(receiver)) budgets.set(receiver, (budgets.get(receiver) ?? 0) - cost);
    left -= price(province);
  }
  if (chosen.length === 0) return null;
  return { take: isGivingIn ? [] : chosen, give: isGivingIn ? chosen : [], money: 0 };
}

/** Gives as much land as it is behind, and asks for a white peace when there is none to give. */
function yieldTo(w: World, s: GameState, war: War, by: number, other: number): TurnEvent[] {
  const terms = bestTerms(w, s, war, by, true);
  return terms ? proposeTerms(w, s, by, other, terms) : proposeCeasefire(w, s, by, other);
}

/** Whoever is ahead asks for land. Against the player only the hopeless give in. Between two of the computer the weaker one does, or they would fight for ever. */
function giveUp(w: World, s: GameState): TurnEvent[] {
  const strength = meansOf(w, s, s.player);
  const toPlayer = enemiesOf(s, s.player).flatMap((enemy) => {
    const war = warBetween(s, enemy, s.player);
    if (!war || s.turn - war.since < FOUGHT_ENOUGH || random(s) >= OFFER_CHANCE) return [];
    const wish = bestTerms(w, s, war, enemy, false);
    if (wish) return proposeTerms(w, s, enemy, s.player, wish);
    return strength < HOPELESS * meansOf(w, s, enemy) ? [] : yieldTo(w, s, war, enemy, s.player);
  });
  const others = s.wars.filter(({ sides, since }) => !sides.includes(s.player) && s.turn - since >= FOUGHT_ENOUGH);
  return [...toPlayer, ...others.flatMap((war) => {
    const [a, b] = war.sides;
    const [weaker, stronger] = meansOf(w, s, a) <= meansOf(w, s, b) ? [a, b] : [b, a];
    const [begs, asks] = [random(s) < CEASEFIRE_CHANCE, random(s) < OFFER_CHANCE];
    if (asks) {
      const wish = bestTerms(w, s, war, stronger, false);
      const events = wish ? proposeTerms(w, s, stronger, weaker, wish) : [];
      if (events.length > 0) return events;
    }
    if (!begs) return [];
    const wish = bestTerms(w, s, war, weaker, false);
    return wish ? proposeTerms(w, s, weaker, stronger, wish) : yieldTo(w, s, war, weaker, stronger);
  })];
}

function pickWar(w: World, s: GameState): TurnEvent[] {
  // Chieftains never attack, so a war with them is no burden.
  const fronts = enemiesOf(s, s.player).filter((enemy) => s.factions[enemy]?.kind === 'major').length;
  if (s.turn <= FIRST_WAR_AFTER || fronts >= MAX_WARS_OF_PLAYER || random(s) >= WAR_CHANCE) return [];
  const neighbours = new Set(s.owner.flatMap((_, province) =>
    (holderOf(s, province) === s.player + 1 ? (w.graph.neighbours[province] ?? []).map((next) => holderOf(s, next) - 1) : [])));
  const willing = [...neighbours].sort((a, b) => a - b).filter((faction) =>
    s.factions[faction]?.kind === 'major' && lordOf(s, faction) === null && canDeclareWar(s, faction, s.player) && isHated(w, s, faction, s.player));
  const by = willing[randomIndex(s, willing.length)];
  if (by === undefined) return [];
  return declareWar(w, s, by, s.player);
}

/** Tickets a lord keeps for more important things than feelings. */
const KEPT_TICKETS = 1;

/** Lords make friends of those who can help or harm them, and enemies of those whose land they want. */
function relate(w: World, s: GameState): void {
  s.factions.forEach((faction, i) => {
    // Vassals leave that to their lord.
    if (faction.kind !== 'major' || !faction.alive || i === s.player || faction.lord !== null) return;
    if (faction.tickets <= KEPT_TICKETS) return;
    const running = s.efforts.filter(({ from }) => from === i);
    const wants = (kind: Effort['kind'], chance: number) => !running.some((effort) => effort.kind === kind) && random(s) < chance;
    const [provokes, improves] = [wants('provoke', PROVOKE_CHANCE), wants('improve', IMPROVE_CHANCE)];
    if (!provokes && !improves) return;
    const around = borderingFactions(w, s, i);
    const neighbours = around.filter((other) => s.factions[other]?.kind === 'major' && !warBetween(s, i, other));
    if (provokes) {
      const prey = neighbours.filter((other) => !friendly(s, i, other) && !isHated(w, s, i, other) && !isFriend(w, s, i, other));
      const target = prey[randomIndex(s, prey.length)];
      if (target !== undefined) startEffort(w, s, i, target, 'provoke');
    }
    if (improves && faction.tickets > KEPT_TICKETS) {
      const useful = neighbours.filter((other) => !isHated(w, s, i, other) && (strengthOf(w, s, other) > strengthOf(w, s, i) || enemiesOf(s, other).some((enemy) => isHated(w, s, i, enemy))));
      const wanted = [...new Set([...useful, ...courted(w, s, i, around)])].sort((a, b) => a - b);
      const target = wanted[randomIndex(s, wanted.length)];
      if (target !== undefined) startEffort(w, s, i, target, 'improve');
    }
  });
}

/** How hard the computer taxes, by the stability of its worst province. */
export function taxFor(isAtWar: boolean, lowest: number): TaxLevel {
  if (lowest <= RESTLESS) return 'low';
  return isAtWar && lowest > CONTENT ? 'high' : 'normal';
}

/** Lords at peace who would owe money after the next turn send home whom they cannot pay. At war they need everybody. */
function cutBack(w: World, s: GameState, lords: ReadonlySet<number>, isAtWar: ReadonlySet<number>, wages: readonly number[]): void {
  const couldOwe = [...lords].filter((lord) => !isAtWar.has(lord) && (s.factions[lord]?.money ?? 0) < (wages[lord] ?? 0));
  if (couldOwe.length === 0) return;
  const incomes = w.rules.economy.incomes(w, s).map(totalOf);
  const shares = new Map<number, number>();
  for (const lord of couldOwe) {
    const [money, wage] = [s.factions[lord]?.money ?? 0, wages[lord] ?? 0];
    const income = incomes[lord] ?? 0;
    // What it has saved puts the cut off until it is needed, and what it owes is paid back at once.
    if (money + income < wage) shares.set(lord, Math.min(MOST_SENT_HOME, 1 - Math.max(0, income + Math.min(0, money)) / wage));
  }
  for (const corps of s.corps) {
    const share = shares.get(corps.faction);
    // The last man stays, since a corps without men is none.
    if (share && menOf(corps) > 1 && !corps.engaged && !isSea(s, corps.at)) sendHome(s, corps, share);
  }
}

const ai: Rules['ai'] = {
  orders(w, s) {
    withCorpsIndex(s, () => {
      const guarding = guards(s);
      const others = s.factions.flatMap((faction, i) => (faction.alive && !friendly(s, i, s.player) ? [i] : []));
      const room = roomMakers(w, s, guarding, others);
      const fleet = fleetOf(w, s);
      for (const corps of s.corps) {
        if (corps.engaged || friendly(s, corps.faction, s.player)) continue;
        corps.order = fleet.keep(corps, room.get(corps.id) ?? lordOrder(w, s, corps, guarding.has(corps.id), fleet));
      }
      ai.joinPlayer(w, s);
    });
  },

  joinPlayer(w, s) {
    const allies = friendsOf(s, s.player);
    if (allies.length === 0) return;
    withCorpsIndex(s, () => {
      const guarding = guards(s);
      const free = s.corps.filter((corps) => allies.includes(corps.faction) && !corps.engaged);
      // Earlier choices are dropped first, so the result does not depend on how often this runs.
      const before = new Map(free.map(({ id, order }) => [id, order]));
      for (const corps of free) corps.order = null;
      const room = roomMakers(w, s, guarding, allies);
      const fleet = fleetOf(w, s);
      for (const corps of free) corps.order = fleet.keep(corps, room.get(corps.id) ?? allyOrder(w, s, corps, guarding.has(corps.id), fleet, before.get(corps.id) ?? null));
    });
  },

  recruit(w, s) {
    const isAtWar = fightersOf(s);
    // At peace every other turn is left for building.
    const isResting = (faction: number) => s.factions[faction]?.kind === 'major' && !isAtWar.has(faction) && s.turn % 2 === 0;
    const money = purses(w, s);
    withCorpsIndex(s, () => fillUp(w, s, money, (faction) => faction !== s.player && s.factions[faction]?.kind === 'major' && !isResting(faction)));
    const places = s.owner.flatMap((owner, province) => {
      if (owner === 0 || owner === s.player + 1 || isResting(owner - 1) || w.rules.stability.isRioting(w, s, province)) return [];
      const men = w.rules.recruit.available(w, s, province);
      return men >= WORTH_A_CORPS ? [{ province, faction: owner - 1, men }] : [];
    });
    // Where the most people are left first.
    places.sort((a, b) => b.men - a.men || a.province - b.province);
    if (places.length === 0) return;
    const land = countOf(s.owner);
    withCorpsIndex(s, () => {
      const corps = countOf(s.corps.map((one) => one.faction));
      for (const { province, faction } of places) {
        const has = corps.get(faction) ?? 0;
        // Chieftains only hold their seat.
        const most = s.factions[faction]?.kind === 'chieftain' ? 1 : corpsLimit(w, land.get(faction + 1) ?? 0);
        const purse = money[faction];
        const plan = purse && has < most ? newCorpsFor(w, s, faction, province, purse) : null;
        if (!purse || !plan) continue;
        const [wage, before] = [wageOfNew(w, s, province, plan.kind, plan.men), s.factions[faction]?.money ?? 0];
        if (raiseCorps(w, s, faction, province, plan.kind, plan.men) !== null) continue;
        corps.set(faction, has + 1);
        purse.wages += wage;
        purse.money -= before - (s.factions[faction]?.money ?? 0);
      }
    });
  },

  build(w, s, factions) {
    const builders = factions.filter((faction) => faction !== s.player && s.factions[faction]?.alive && s.factions[faction]?.kind === 'major');
    if (builders.length === 0) return;
    const [money, homes] = [purses(w, s), homesOf(s)];
    for (const faction of builders) {
      const purse = money[faction];
      const plans = purse ? buildingPlans(w, s, faction, purse, homes) : [];
      for (const { province, building } of plans) construct(w, s, faction, province, building);
    }
  },

  govern(w, s) {
    const lords = new Set(s.factions.flatMap(({ alive, kind }, i) => (alive && kind === 'major' && i !== s.player ? [i] : [])));
    const lowest = new Map<number, number>();
    const foreign = new Map<number, number[]>();
    s.owner.forEach((owner, province) => {
      const lord = owner - 1;
      if (!lords.has(lord) || s.occupier[province]) return;
      lowest.set(lord, Math.min(lowest.get(lord) ?? Infinity, s.stability[province] ?? Infinity));
      if (isWorthAssimilating(w, s, lord, province)) foreign.set(lord, [...(foreign.get(lord) ?? []), province]);
    });
    const isAtWar = fightersOf(s);
    const wages = wagesOf(w, s);
    for (const lord of lords) {
      const country = s.factions[lord];
      if (!country) continue;
      const level = taxFor(isAtWar.has(lord), lowest.get(lord) ?? Infinity);
      if (taxWait(w, s, lord, level) === 0) country.taxLevel = level;
      let spare = spendable(w, s, lord) - (wages[lord] ?? 0) * RESERVE_TURNS;
      for (const province of foreign.get(lord) ?? []) {
        spare -= w.rules.economy.assimilationCost(w, s, province);
        if (spare >= 0) assimilate(w, s, lord, province);
      }
    }
    cutBack(w, s, lords, isAtWar, wages);
  },

  savings: (_w, _s, _faction, income) => SAVED_TURNS * income,

  repairBudget: (w, s) => purses(w, s).map(({ money, wages }) => Math.max(0, money - wages * RESERVE_TURNS)),

  answerVotes,

  shares: divide,
  claims,

  diplomacy(w, s) {
    const events = [...demandLand(w, s), ...giveUp(w, s), ...pickWar(w, s), ...renewPacts(w, s), ...court(w, s)];
    relate(w, s);
    return events;
  },
};
export default ai;
