import { friendly, hostile, recentlyRefused, truceBetween, vassalsOf, warBetween } from './diplomacy.ts';
import { attackable, canCapture, heldByFriend } from './march.ts';
import { random } from './random.ts';
import { changeOpinion, judgeWar, opinionOf, pairOf, stopAnnexations, stopEfforts } from './relations.ts';
import type { World } from './rules.ts';
import { isWeaker, swear } from './vassals.ts';
import { addCorps, changeHands, holderOf, isSea, joinedHomes, menOf, moveCorps, newCorps, removeCorps, type Corps, type GameState, type Stake, type TurnEvent, type Unit, type War } from './state.ts';

/** `vassal`: the loser has to obey the winner. */
export interface Demand { provinces: number[]; men: number; money: number; vassal?: boolean }
export type DemandProblem = 'badTarget' | 'notWeaker' | 'landLeft' | 'progress' | 'points' | 'notAdjacent' | 'notTheirs' | 'men' | 'money' | 'badMoney';

/** Rounding errors in prices must not cost anybody a province. */
const TOLERANCE = 1e-9;

const provincesOf = (s: GameState, faction: number): number[] => s.owner.flatMap((owner, province) => (owner === faction + 1 ? [province] : []));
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
export function eliminate(s: GameState, faction: number): TurnEvent[] {
  const events = [...stopAnnexations(s, faction, 'lost'), ...vassalsOf(s, faction).map((vassal): TurnEvent => ({ type: 'vassalLeft', lord: faction, vassal, why: 'lordGone' }))];
  const lost = s.factions[faction];
  if (lost) Object.assign(lost, { alive: false, lord: null, restless: 0 });
  for (const vassal of s.factions) if (vassal.lord === faction) Object.assign(vassal, { lord: null, restless: 0 });
  s.annexations = s.annexations.filter(({ by }) => by !== faction);
  for (const corps of corpsOf(s, faction)) removeCorps(s, corps);
  const without = <T extends { sides: [number, number] }>(list: T[]): T[] => list.filter(({ sides }) => !sides.includes(faction));
  s.wars = without(s.wars);
  s.truces = without(s.truces);
  s.refusals = without(s.refusals);
  s.alliances = without(s.alliances);
  s.efforts = s.efforts.filter(({ from, to }) => from !== faction && to !== faction);
  s.opinions = Object.fromEntries(Object.entries(s.opinions).filter(([key]) => !pairOf(key).includes(faction)));
  s.ceasefireOffers = s.ceasefireOffers.filter((other) => other !== faction);
  delete s.allianceAsked[faction];
  s.occupier.forEach((holder, province) => {
    if (holder === faction + 1) changeHands(s, province, { occupier: 0 });
  });
  return events;
}

// ---------- War ----------

function stakeOf(w: World, s: GameState, faction: number): Stake {
  const capital = s.factions[faction]?.capital ?? 0;
  const land = Object.fromEntries(provincesOf(s, faction).map((province) => [province, w.rules.peace.provincePoints(w, s, province, province === capital)]));
  return { land, capital, landPoints: Object.values(land).reduce((sum, points) => sum + points, 0), men: totalMen(corpsOf(s, faction)), killed: 0 };
}

export function canDeclareWar(s: GameState, a: number, b: number): boolean {
  const alive = s.factions[a]?.alive && s.factions[b]?.alive;
  return Boolean(alive) && a !== b && !warBetween(s, a, b) && !friendly(s, a, b) && !truceBetween(s, a, b);
}

/** Writes down a war and what both countries are worth now. What others think of it is not looked at. */
export function startWar(w: World, s: GameState, a: number, b: number): void {
  s.wars.push({ sides: [a, b], since: s.turn, stakes: [stakeOf(w, s, a), stakeOf(w, s, b)] });
}

/** Fixes what both countries are worth. Does nothing during a truce or between friends. */
export function declareWar(w: World, s: GameState, a: number, b: number): TurnEvent[] {
  if (!canDeclareWar(s, a, b)) return [];
  const just = judgeWar(w, s, a, b);
  stopEfforts(s, a, b, 'improve');
  const isBuying = s.annexations.some(({ by, of }) => by === a && of === b);
  const stopped = isBuying ? stopAnnexations(s, b, 'cancelled') : [];
  startWar(w, s, a, b);
  settle(w, s);
  return [{ type: 'warDeclared', by: a, on: b, just }, ...stopped];
}

export function endWar(w: World, s: GameState, a: number, b: number): void {
  s.wars = s.wars.filter(({ sides }) => !(sides.includes(a) && sides.includes(b)));
  s.truces.push({ sides: [a, b], until: s.turn + w.bundle.balance.peace.truceTurns });
  s.ceasefireOffers = s.ceasefireOffers.filter((other) => !(a === s.player && other === b) && !(b === s.player && other === a));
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

/** Whether the war has gone far enough for the winner to demand anything. */
export const mayDemand = (w: World, s: GameState, war: War, winner: number): boolean =>
  w.rules.peace.score(w, s, war, winner).progress + TOLERANCE >= w.bundle.balance.peace.demandAt;

export function demandProblem(w: World, s: GameState, war: War, winner: number, demand: Demand): DemandProblem | null {
  const loser = loserOf(war, winner);
  const { points } = w.rules.peace.score(w, s, war, winner);
  if (!mayDemand(w, s, war, winner)) return 'progress';
  // Land held by a third country is not the loser's to give.
  const theirs = (province: number) => s.owner[province] === loser + 1 && [0, winner + 1].includes(s.occupier[province] ?? 0);
  if (new Set(demand.provinces).size !== demand.provinces.length || !demand.provinces.every(theirs)) return 'notTheirs';
  if (connectedOf(w, s, winner, demand.provinces).length !== demand.provinces.length) return 'notAdjacent';
  if (demand.vassal) {
    // A chieftain who loses its seat joins the winner anyway.
    if (s.factions[loser]?.kind !== 'major') return 'badTarget';
    if (!isWeaker(w, s, loser, winner)) return 'notWeaker';
    if (demand.provinces.length >= provincesOf(s, loser).length) return 'landLeft';
  }
  const { men, money } = demand;
  const possible = men === 0 || (Number.isInteger(men) && men >= w.bundle.balance.combat.minMen && men <= totalMen(corpsOf(s, loser)));
  if (!possible) return 'men';
  if (!Number.isInteger(money) || money < 0) return 'badMoney';
  if (money > Math.max(0, s.factions[loser]?.money ?? 0)) return 'money';
  return priceOf(w, s, war, winner, demand) > points + TOLERANCE ? 'points' : null;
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

function moveCapital(w: World, s: GameState, faction: number): void {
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
  const { units, homes } = takeMen(s, loser, demand.men);
  const [payer, taker] = [s.factions[loser], s.factions[winner]];
  if (payer && taker) {
    payer.money -= demand.money;
    taker.money += demand.money;
  }
  endWar(w, s, winner, loser);
  if (demand.provinces.length > 0) changeOpinion(w, s, winner, loser, w.bundle.balance.relations.landTaken);
  for (const province of demand.provinces) {
    changeHands(s, province, { owner: winner + 1, occupier: 0 });
    s.repairing[province] = false;
  }
  const events: TurnEvent[] = [{ type: 'peace', winner, loser, provinces: demand.provinces, men: demand.men, money: demand.money, ...(demand.vassal ? { vassal: true } : {}) }];
  moveCapital(w, s, loser);
  if (provincesOf(s, loser).length === 0) {
    events.push(...eliminate(s, loser));
    events.push({ type: 'eliminated', faction: loser });
  }
  for (const corps of demand.men > 0 ? corpsOf(s, loser) : []) {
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
  const place = musterPlace(s, winner);
  if (units.length > 0 && place !== undefined) addCorps(s, newCorps(s, winner, place, units, 0, homes));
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

// ---------- Ceasefires ----------

/** Ends a war without demands: everything goes back. */
export function acceptCeasefire(w: World, s: GameState, a: number, b: number): TurnEvent[] {
  endWar(w, s, a, b);
  settle(w, s);
  return [{ type: 'ceasefire', sides: [a, b] }];
}

export function refuseCeasefire(w: World, s: GameState, proposer: number, other: number): TurnEvent[] {
  s.ceasefireOffers = s.ceasefireOffers.filter((faction) => faction !== proposer);
  s.refusals.push({ sides: [proposer, other], until: s.turn + w.bundle.balance.peace.ceasefireRetry });
  return [{ type: 'ceasefireOffered', by: proposer, to: other, refused: true }];
}

/** The computer answers by chance; the player finds the offer in `ceasefireOffers`. */
export function proposeCeasefire(w: World, s: GameState, proposer: number, other: number): TurnEvent[] {
  if (!warBetween(s, proposer, other) || recentlyRefused(s, proposer, other)) return [];
  if (other === s.player) {
    if (s.ceasefireOffers.includes(proposer)) return [];
    s.ceasefireOffers.push(proposer);
    return [{ type: 'ceasefireOffered', by: proposer, to: other, refused: false }];
  }
  if (random(s) < w.rules.peace.ceasefireChance(w, s, proposer, other)) return acceptCeasefire(w, s, proposer, other);
  return refuseCeasefire(w, s, proposer, other);
}
