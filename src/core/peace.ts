import { inviteAllies, sendCalls } from './calls.ts';
import { alliesOf, dropHelpers, friendly, headOf, helpedBy, hostile, isHelping, isPair, otherOf, punishedIn, punishmentBetween, takeCredit, truceBetween, vassalsOf, warBetween } from './diplomacy.ts';
import { attackable, canCapture, heldByFriend } from './march.ts';
import { changeOpinion, judgeWar, opinionOf, pairOf, stopAnnexations, stopEfforts } from './relations.ts';
import type { World } from './rules.ts';
import { stabilityWhenTaken } from './stability.ts';
import { succeed } from './punish.ts';
import { addTyranny, forgive, gainOfLand, gainOfWar } from './tyranny.ts';
import { isTheirs, sharesProblem, trucesAfter } from './spoils.ts';
import { isWeaker, swear } from './vassals.ts';
import { addCorps, changeHands, holderOf, isSea, joinedHomes, menOf, moveCorps, newCorps, removeCorps, type Corps, type Demand, type GameState, type Stake, type TurnEvent, type Unit, type War } from './state.ts';

export type DemandProblem = 'punished' | 'badTarget' | 'notWeaker' | 'landLeft' | 'progress' | 'points' | 'notAdjacent' | 'notTheirs' | 'men' | 'money' | 'badMoney';

/** Rounding errors in prices must not cost anybody a province. */
const TOLERANCE = 1e-9;

export const provincesOf = (s: GameState, faction: number): number[] => s.owner.flatMap((owner, province) => (owner === faction + 1 ? [province] : []));
const corpsOf = (s: GameState, faction: number): Corps[] => s.corps.filter((corps) => corps.faction === faction);
const totalMen = (corps: Corps[]): number => corps.reduce((sum, one) => sum + menOf(one), 0);

// ---------- Putting the board in order ----------

/** The closest province a corps can live in and get to: its own country's, else a friend's. */
function homeFor(w: World, s: GameState, corps: Corps): number | undefined {
  const search = (ways: readonly (readonly number[])[]): number | undefined => {
    const steps = new Map([[corps.at, 0]]);
    for (const [at, step] of steps) for (const next of ways[at] ?? []) if (!steps.has(next)) steps.set(next, step + 1);
    const closest = (fits: (holder: number) => boolean) => {
      const distance = (province: number) => steps.get(province) ?? Infinity;
      const places = s.owner.flatMap((_, province) => (steps.has(province) && holderOf(s, province) > 0 && fits(holderOf(s, province) - 1) ? [province] : []));
      return places.sort((a, b) => distance(a) - distance(b) || w.graph.km(corps.at, a) - w.graph.km(corps.at, b) || a - b)[0];
    };
    return closest((holder) => holder === corps.faction) ?? closest((holder) => friendly(s, holder, corps.faction));
  };
  // Whoever cannot walk is taken over the sea.
  return search(w.graph.neighbours) ?? search(w.graph.ways);
}

/** Whether a corps at sea has a coast to go to: of its own side, or one it may conquer. */
function hasLandfall(w: World, s: GameState, corps: Corps): boolean {
  const zones = new Set([corps.at]);
  for (const zone of zones) for (const next of w.graph.ways[zone] ?? []) {
    if (isSea(s, next)) zones.add(next);
    if (!isSea(s, next) && (heldByFriend(s, corps.faction, next) || (canCapture(w, corps) && attackable(s, corps.faction, next)))) return true;
  }
  return false;
}

/** Takes a corps out of whatever it is doing and off land it may not stand on. Returns false when it has nowhere to go and stays. */
export function sendHome(w: World, s: GameState, corps: Corps): boolean {
  const home = homeFor(w, s, corps);
  Object.assign(corps, { order: null, engaged: false, cameFrom: null });
  if (home === undefined) return false;
  moveCorps(s, corps, home);
  return true;
}

/**
 * After any change of owners or relations: occupations without a war end, corps leave land they may no
 * longer stand on or a sea without any coast for them, and fights against people who are no longer enemies stop.
 * A corps with nowhere to go stays.
 */
export function settle(w: World, s: GameState): void {
  s.occupier.forEach((holder, province) => {
    if (holder === 0) return;
    const owner = s.owner[province] ?? 0;
    if (owner === 0 || !hostile(s, holder - 1, owner - 1)) changeHands(s, province, { occupier: 0 });
  });
  for (const corps of s.corps) {
    const mayStay = isSea(s, corps.at) ? hasLandfall(w, s, corps) : w.rules.movement.canPass(s, corps.faction, corps.at);
    if (!mayStay) sendHome(w, s, corps);
    if (!corps.engaged || (corps.order?.type === 'attack' && attackable(s, corps.faction, corps.order.to))) continue;
    corps.order = null;
    corps.engaged = false;
  }
}

/** Takes a faction out of the game: no corps, wars, pacts or occupied land of it remain, and its vassals are free. Tells who loses a purchase or a lord by it. */
export function eliminate(w: World, s: GameState, faction: number): TurnEvent[] {
  const events = [...succeed(w, s, faction), ...stopAnnexations(s, faction, 'lost'), ...vassalsOf(s, faction).map((vassal): TurnEvent => ({ type: 'vassalLeft', lord: faction, vassal, why: 'lordGone' }))];
  const lost = s.factions[faction];
  if (lost) Object.assign(lost, { alive: false, lord: null, sworn: 0, restless: 0, tyranny: 0 });
  for (const vassal of s.factions) if (vassal.lord === faction) Object.assign(vassal, { lord: null, sworn: 0, restless: 0 });
  s.annexations = s.annexations.filter(({ by }) => by !== faction);
  const isLeft = ({ by, of }: { by: number; of: number }) => by !== faction && of !== faction;
  [s.consents, s.ballots] = [s.consents.filter(isLeft), s.ballots.filter(isLeft)];
  for (const corps of corpsOf(s, faction)) removeCorps(s, corps);
  const without = <T extends { sides: [number, number] }>(list: T[]): T[] => list.filter(({ sides }) => !sides.includes(faction));
  const punished = s.wars.flatMap((war) => (war.sides.includes(faction) ? (punishedIn(war) ?? []) : []));
  s.wars = without(s.wars);
  for (const one of punished) forgive(w, s, one);
  s.truces = without(s.truces);
  s.refusals = without(s.refusals);
  s.alliances = without(s.alliances);
  dropHelpers(s);
  s.efforts = s.efforts.filter(({ from, to }) => from !== faction && to !== faction);
  s.opinions = Object.fromEntries(Object.entries(s.opinions).filter(([key]) => !pairOf(key).includes(faction)));
  s.peaceOffers = s.peaceOffers.filter(({ from }) => from !== faction);
  s.renewals = s.renewals.filter(({ by }) => by !== faction);
  s.calls = s.calls.filter(({ from, on }) => from !== faction && on !== faction);
  s.parleys = s.parleys.filter(({ by, on }) => by !== faction && on !== faction);
  delete s.allianceAsked[faction];
  s.occupier.forEach((holder, province) => {
    if (holder === faction + 1) changeHands(s, province, { occupier: 0 });
  });
  return events;
}

// ---------- War ----------

/** What a country is worth now, as it counts in a war that begins. */
export function stakeOf(w: World, s: GameState, faction: number): Stake {
  const capital = s.factions[faction]?.capital ?? 0;
  const land = Object.fromEntries(provincesOf(s, faction).map((province) => [province, w.rules.peace.provincePoints(w, s, province, province === capital)]));
  return { land, capital, landPoints: Object.values(land).reduce((sum, points) => sum + points, 0), men: totalMen(corpsOf(s, faction)), killed: 0, killedBy: {} };
}

export function canDeclareWar(s: GameState, a: number, b: number): boolean {
  const alive = s.factions[a]?.alive && s.factions[b]?.alive;
  return Boolean(alive) && a !== b && !warBetween(s, a, b) && !friendly(s, a, b) && !truceBetween(s, a, b) && !isHelping(s, a, b) && !punishmentBetween(s, a, b);
}

/** Whoever has a war of its own with a country no longer fights it for somebody else, and takes the men it has killed so far along. */
function stopHelping(s: GameState, faction: number, on: number): number {
  let killed = 0;
  for (const war of s.wars) for (const side of [0, 1] as const) {
    if (war.sides[otherOf(side)] !== on || !helpedBy(s, war, side).includes(faction)) continue;
    war.helpers[side] = war.helpers[side].filter((helper) => helper.faction !== faction);
    killed += takeCredit(war, side, faction);
  }
  return killed;
}

/** Two countries that begin to fight want nothing good from each other any more: `a` gives up buying `b`, and what they had agreed on or voted about is gone. */
export function forgetDeals(s: GameState, a: number, b: number): TurnEvent[] {
  const isBetween = ({ by, of }: { by: number; of: number }) => (by === a && of === b) || (by === b && of === a);
  [s.consents, s.ballots] = [s.consents.filter((one) => !isBetween(one)), s.ballots.filter((one) => !isBetween(one))];
  stopEfforts(s, a, b, 'improve');
  return s.annexations.some(({ by, of }) => by === a && of === b) ? stopAnnexations(s, b, 'cancelled') : [];
}

/** Writes down a war and what both countries are worth now. What others think of it is not looked at. */
export function startWar(w: World, s: GameState, a: number, b: number): War {
  const [byA, byB] = [stopHelping(s, a, b), stopHelping(s, b, a)];
  const war: War = { sides: [a, b], since: s.turn, stakes: [{ ...stakeOf(w, s, a), killed: byB }, { ...stakeOf(w, s, b), killed: byA }], helpers: [[], []], quiet: [0, 0] };
  s.wars.push(war);
  return war;
}

/**
 * Fixes what both countries are worth. Does nothing during a truce or between friends.
 * Then both sides call their allies: the computer all it can, the player those in `call` when it attacks, and nobody yet when it is attacked.
 */
export function declareWar(w: World, s: GameState, a: number, b: number, call?: readonly number[]): TurnEvent[] {
  if (!canDeclareWar(s, a, b)) return [];
  const [ours, theirs] = [headOf(s, a), headOf(s, b)];
  const everybody = (head: number) => (head === s.player ? [] : alliesOf(s, head));
  const helpers = inviteAllies(w, s, ours, b, call ?? everybody(ours), false, true);
  const defenders = inviteAllies(w, s, theirs, a, everybody(theirs), true, true);
  const just = judgeWar(w, s, a, b);
  const stopped = forgetDeals(s, a, b);
  const war = startWar(w, s, a, b);
  if (!just) war.isUnjust = true;
  settle(w, s);
  const resented = addTyranny(w, s, a, gainOfWar(w, just), just ? 'war' : 'unjustWar');
  return [{ type: 'warDeclared', by: a, on: b, just }, ...resented, ...stopped, ...sendCalls(w, s, ours, b, helpers), ...sendCalls(w, s, theirs, a, defenders)];
}

/** Those who will have peace together with the two main countries, for the news of it. Left out when there are none. */
export function restingIn(war: War): { resting?: number[] } {
  const resting = war.helpers.flat().map(({ faction }) => faction);
  return resting.length > 0 ? { resting } : {};
}

/** Ends a war for everybody who fought in it. Tells who has to leave another war because of that peace. */
export function endWar(w: World, s: GameState, a: number, b: number): TurnEvent[] {
  const war = warBetween(s, a, b);
  const pairs = war ? trucesAfter(s, war) : [];
  s.wars = s.wars.filter((one) => one !== war);
  const punished = war ? punishedIn(war) : null;
  if (punished !== null) forgive(w, s, punished);
  for (const sides of pairs) s.truces.push({ sides, until: s.turn + w.bundle.balance.peace.truceTurns });
  const before = s.wars.map(({ helpers }) => helpers.map((list) => list.map(({ faction }) => faction)));
  dropHelpers(s);
  const left = s.wars.flatMap((one, i) => ([0, 1] as const).flatMap((side) => (before[i]?.[side] ?? [])
    .filter((faction) => !helpedBy(s, one, side).includes(faction))
    .map((faction): TurnEvent => ({ type: 'leftWar', faction, by: one.sides[side], on: one.sides[otherOf(side)] }))));
  s.parleys = s.parleys.filter(({ by, on }) => !isPair([a, b], by, on));
  s.peaceOffers = s.peaceOffers.filter(({ from }) => !(a === s.player && from === b) && !(b === s.player && from === a));
  return left;
}

// ---------- Peace with demands ----------

const loserOf = (war: War, winner: number): number => (war.sides[0] === winner ? war.sides[1] : war.sides[0]);

export function priceOf(w: World, s: GameState, war: War, winner: number, demand: Demand): number {
  const { landPrice, menPerPoint, moneyPerPoint } = w.rules.peace;
  const loser = loserOf(war, winner);
  const forObeying = demand.vassal ? w.rules.peace.vassalPrice(w, w.rules.peace.score(w, s, war, winner).points) : 0;
  return forObeying + demand.provinces.reduce((sum, province) => sum + landPrice(w, war, loser, province), 0) + demand.men / menPerPoint(w) + demand.money / moneyPerPoint(w);
}

/** The provinces of a demand that touch the winner's land, directly or through other demanded ones. A coast it occupies is as good as its own. */
export function connectedOf(w: World, s: GameState, winner: number, provinces: number[]): number[] {
  const wanted = new Set(provinces);
  const landings = provinces.filter((province) => s.occupier[province] === winner + 1 && (w.graph.coasts[province] ?? []).length > 0);
  const reached = new Set([...provincesOf(s, winner), ...landings]);
  for (const at of reached) for (const next of w.graph.neighbours[at] ?? []) if (wanted.has(next)) reached.add(next);
  return provinces.filter((province) => reached.has(province));
}

/** Whether a beaten country can hand over that many men, when `gone` of them go to somebody else. */
export const canGiveUp = (w: World, s: GameState, loser: number, men: number, gone = 0): boolean =>
  men === 0 || (Number.isInteger(men) && men >= w.bundle.balance.combat.minMen && men <= totalMen(corpsOf(s, loser)) - gone);

/** The progress from which on a country can end a war, as a share. Those who punish somebody need less. */
export function goalOf(w: World, war: War, faction: number): number {
  const { peace, tyranny } = w.bundle.balance;
  const punished = punishedIn(war);
  return punished === null || punished === faction ? peace.demandAt : (tyranny?.demandAt ?? peace.demandAt);
}
const isFarAhead = (w: World, s: GameState, war: War, winner: number): boolean => w.rules.peace.score(w, s, war, winner).progress + TOLERANCE >= goalOf(w, war, winner);
/** Whether the war has gone far enough for the winner to demand anything. Whoever is punished never may. */
export const mayDemand = (w: World, s: GameState, war: War, winner: number): boolean => punishedIn(war) !== winner && isFarAhead(w, s, war, winner);
/** Whether a country that is punished has beaten the leader of the others: then they have to let it go, and that is all it gets. */
export const hasPrevailed = (w: World, s: GameState, war: War, faction: number): boolean => punishedIn(war) === faction && isFarAhead(w, s, war, faction);

export function demandProblem(w: World, s: GameState, war: War, winner: number, demand: Demand): DemandProblem | null {
  if (punishedIn(war) === winner) return 'punished';
  const loser = loserOf(war, winner);
  // Worked out once: it goes over the whole map.
  const { points, progress } = w.rules.peace.score(w, s, war, winner);
  if (progress + TOLERANCE < goalOf(w, war, winner)) return 'progress';
  // Land held by a third country is not the loser's to give.
  if (new Set(demand.provinces).size !== demand.provinces.length || !demand.provinces.every((province) => isTheirs(s, war, loser, province))) return 'notTheirs';
  if (connectedOf(w, s, winner, demand.provinces).length !== demand.provinces.length) return 'notAdjacent';
  if (demand.vassal) {
    // A chieftain who loses its seat joins the winner anyway.
    if (s.factions[loser]?.kind !== 'major' || war.isPunitive) return 'badTarget';
    if (!isWeaker(w, s, loser, winner)) return 'notWeaker';
    const taken = (demand.shares ?? []).reduce((sum, share) => sum + share.provinces.length, demand.provinces.length);
    if (taken >= provincesOf(s, loser).length) return 'landLeft';
  }
  const { men, money } = demand;
  if (!canGiveUp(w, s, loser, men)) return 'men';
  if (!Number.isInteger(money) || money < 0) return 'badMoney';
  if (money > Math.max(0, s.factions[loser]?.money ?? 0)) return 'money';
  if (priceOf(w, s, war, winner, demand) > points + TOLERANCE) return 'points';
  return sharesProblem(w, s, war, winner, demand, demand.shares ?? []);
}

/** Takes exactly `men` from all corps of a faction, in proportion to their size, and tells where they come from. */
function takeMen(s: GameState, faction: number, men: number): Pick<Corps, 'units' | 'homes'> {
  const before = new Map(corpsOf(s, faction).map((corps) => [corps.id, menOf(corps)]));
  const units = corpsOf(s, faction).flatMap((corps) => corps.units);
  const total = units.reduce((sum, unit) => sum + unit.men, 0);
  const wanted = Math.min(men, total);
  const taken: Unit[] = [];
  let counted = 0;
  let given = 0;
  for (const unit of units) {
    counted += unit.men;
    // Rounding the running total keeps the sum exact.
    const upTo = Math.round((counted / total) * wanted);
    const share = upTo - given;
    given = upTo;
    unit.men -= share;
    const same = taken.find((other) => other.class === unit.class && other.lag === unit.lag);
    if (same) same.men += share;
    if (!same && share > 0) taken.push({ ...unit, men: share });
  }
  const groups: Pick<Corps, 'units' | 'homes'>[] = [];
  for (const corps of corpsOf(s, faction)) {
    corps.units = corps.units.filter((unit) => unit.men > 0);
    // Those who changed sides do not come back.
    const gone = (before.get(corps.id) ?? 0) - menOf(corps);
    corps.full -= gone;
    groups.push({ homes: corps.homes, units: [{ class: '', lag: 0, men: gone }] });
  }
  return { units: taken, homes: joinedHomes(...groups) };
}

/** Gives a country that has lost its capital the best province it has left. */
export function moveCapital(w: World, s: GameState, faction: number): void {
  const country = s.factions[faction];
  if (!country || s.owner[country.capital] === faction + 1) return;
  const points = (province: number) => w.rules.peace.provincePoints(w, s, province, false);
  const isTaken = (province: number) => Number((s.occupier[province] ?? 0) > 0);
  const [best] = provincesOf(s, faction).sort((a, b) => isTaken(a) - isTaken(b) || points(b) - points(a) || a - b);
  if (best !== undefined) country.capital = best;
}

/** Where men handed over by a beaten country report for duty. */
function musterPlace(s: GameState, faction: number): number | undefined {
  const held = (province: number | undefined) => province !== undefined && holderOf(s, province) === faction + 1;
  const capital = s.factions[faction]?.capital;
  return held(capital) ? capital : provincesOf(s, faction).find(held);
}

/** Ends a war on the winner's terms. The caller has checked them with demandProblem(). */
export function signPeace(w: World, s: GameState, war: War, winner: number, demand: Demand): TurnEvent[] {
  const loser = loserOf(war, winner);
  const shares = (demand.shares ?? []).filter(({ provinces, money, men = 0 }) => provinces.length > 0 || money > 0 || men > 0);
  const given = [{ faction: winner, men: demand.men }, ...shares].map(({ faction, men = 0 }) => ({ faction, men, ...takeMen(s, loser, men) }));
  const isShort = given.some(({ men }) => men > 0);
  const rest = restingIn(war);
  const gains = war.isPunitive ? [] : [{ faction: winner, provinces: demand.provinces }, ...shares].map(({ faction, provinces }) => ({ faction, by: gainOfLand(w, s, provinces) }));
  const left = endWar(w, s, winner, loser);
  for (const { faction, provinces, money } of [{ faction: winner, provinces: demand.provinces, money: demand.money }, ...shares]) {
    const [payer, taker] = [s.factions[loser], s.factions[faction]];
    if (payer && taker) {
      payer.money -= money;
      taker.money += money;
    }
    if (provinces.length > 0 && !war.isPunitive) changeOpinion(w, s, faction, loser, w.bundle.balance.relations.landTaken);
    for (const province of provinces) {
      changeHands(s, province, { owner: faction + 1, occupier: 0, stability: stabilityWhenTaken(w, s, province) });
      s.repairing[province] = false;
    }
  }
  const events: TurnEvent[] = [{ type: 'peace', winner, loser, provinces: demand.provinces, men: demand.men, money: demand.money, ...(demand.vassal ? { vassal: true } : {}), ...(shares.length > 0 ? { shares } : {}), ...rest }, ...left];
  for (const { faction, by } of gains) events.push(...addTyranny(w, s, faction, by, 'land'));
  moveCapital(w, s, loser);
  if (provincesOf(s, loser).length === 0) {
    events.push(...eliminate(w, s, loser));
    events.push({ type: 'eliminated', faction: loser });
  }
  for (const corps of isShort ? corpsOf(s, loser) : []) {
    if (menOf(corps) > 0) continue;
    events.push({ type: 'destroyed', corps: corps.id, faction: loser, province: corps.at });
    removeCorps(s, corps);
  }
  if (demand.vassal) {
    events.push(...swear(w, s, winner, loser, true));
    // With the hatred of the war it would leave at once.
    changeOpinion(w, s, winner, loser, w.bundle.balance.relations.start - opinionOf(w, s, winner, loser));
  }
  settle(w, s);
  for (const { faction, units, homes } of given) {
    const place = musterPlace(s, faction);
    if (units.length > 0 && place !== undefined) addCorps(s, newCorps(s, faction, place, units, 0, homes));
  }
  return events;
}

/** Whether the loser, made a vassal, would be stronger than the winner as soon as the peace is signed and land goes back. The demand must be possible. */
export function wouldOutgrow(w: World, s: GameState, war: War, winner: number, demand: Demand): boolean {
  const after = structuredClone(s);
  const loser = loserOf(war, winner);
  const same = warBetween(after, winner, loser);
  if (!demand.vassal || !same) return false;
  signPeace(w, after, same, winner, demand);
  const strengths = w.rules.peace.strengths(w, after);
  return (strengths[loser] ?? 0) > (strengths[winner] ?? 0);
}
