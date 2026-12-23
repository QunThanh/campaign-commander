import { alliesOf } from './diplomacy.ts';
import { ascending, assaults, clashes, destroy, dropOrder, hurt, type Turn } from './battle.ts';
import { bombard } from './bombard.ts';
import { attackable, enemyAt, heldByFriend, routeOf } from './march.ts';
import { eliminate, refuseCeasefire, settle } from './peace.ts';
import { gatherRecruits, regrow, reinforceCorps } from './recruit.ts';
import { advanceRelations, expireAlliances } from './relations.ts';
import type { World } from './rules.ts';
import { addUnit, menOf, moveCorps, removeCorps, withCorpsIndex, type Corps, type GameState, type TurnEvent } from './state.ts';

const FULL_WALL = 100;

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
  const sensible = attacks ? attackable(s, corps.faction, order.to) : heldByFriend(s, corps.faction, order.to);
  const path = sensible ? routeOf(w, s, corps, order.to) : null;
  if (!path) return cancelOrder(t, corps, order.to);

  const from = corps.at;
  const end = path.length - 1;
  const speed = w.rules.movement.speed(w, corps);
  corps.cameFrom = from;
  if (attacks && end === 0) arrived.add(corps.id);
  for (let step = 1; step <= Math.min(speed, end); step++) {
    if (attacks && step === end) {
      arrived.add(corps.id);
      break;
    }
    corps.cameFrom = corps.at;
    moveCorps(s, corps, path[step] as number);
    if (enemyAt(s, corps.faction, corps.at)) break;
  }
  if (corps.at !== from) events.push({ type: 'marched', corps: corps.id, faction: corps.faction, from, to: corps.at });
  if (!attacks && corps.at === order.to && !enemyAt(s, corps.faction, corps.at)) corps.order = null;
}

function merge(t: Turn, corps: Corps): void {
  const { s, events } = t;
  if (corps.order?.type !== 'merge') return;
  const { into } = corps.order;
  const target = s.corps.find((other) => other.id === into);
  if (!target || target === corps || target.faction !== corps.faction || target.at !== corps.at || target.engaged) return cancelOrder(t, corps, corps.at);
  for (const unit of corps.units) addUnit(target, unit, corps.wins);
  events.push({ type: 'merged', corps: corps.id, into, faction: corps.faction, province: corps.at });
  removeCorps(s, corps);
}

function attrition({ w, s, events, strained }: Turn): void {
  // Everybody's situation is judged before anyone loses men.
  const strains = s.corps.map((corps) => ({ corps, strain: w.rules.supply.strain(w, s, corps) }));
  for (const { corps, strain } of strains) {
    corps.cutOffTurns = strain?.cutOff ? corps.cutOffTurns + 1 : 0;
    if (!strain) continue;
    strained.add(corps.id);
    const lost = hurt(corps, 1 - strain.loss);
    events.push({ type: 'attrition', corps: corps.id, faction: corps.faction, province: corps.at, lost, cutOff: strain.cutOff, surrounded: strain.surrounded });
  }
}

function dropSmallCorps(t: Turn): void {
  const { minMen } = t.w.bundle.balance.combat;
  for (const corps of t.s.corps.filter((one) => menOf(one) < minMen)) destroy(t, corps);
}

/** Men are called up, join the corps at home or new ones, and the people grow back. */
function recruit({ w, s, strained, assaulted }: Turn): void {
  gatherRecruits(w, s);
  reinforceCorps(w, s, (corps) => strained.has(corps.id) || assaulted.has(corps.at));
  w.rules.ai.recruit(w, s);
  regrow(w, s);
}

function repair({ w, s, events, assaulted, shelled }: Turn): void {
  const { buildings, combat } = w.bundle.balance;
  const garrison = w.rules.setup.garrison(w, s.difficulty);
  s.owner.forEach((owner, province) => {
    if (assaulted.has(province)) return;
    if (owner === 0) s.garrison[province] = garrison;
    const wall = s.wall[province] ?? 0;
    const wanted = s.repairing[province] || (s.occupier[province] || owner) !== s.player + 1;
    if (wall >= FULL_WALL || !wanted || shelled.has(province) || !s.buildings[province]?.includes(buildings.wall)) return;
    s.wall[province] = Math.min(FULL_WALL, wall + combat.wallRepair);
    if (s.wall[province] !== FULL_WALL) return;
    s.repairing[province] = false;
    events.push({ type: 'wallRepaired', province });
  });
}

/** Factions without land leave the game. */
function removeLost({ s, events }: Turn): void {
  const owners = new Set(s.owner);
  s.factions.forEach((faction, i) => {
    if (!faction.alive || owners.has(i + 1)) return;
    eliminate(s, i);
    events.push({ type: 'eliminated', faction: i });
  });
}

/** Ends the game when the player has no land left, or no lord remains besides the player and its allies. */
export function judge(s: GameState): TurnEvent[] {
  if (s.outcome) return [];
  const ours = new Set([s.player, ...alliesOf(s, s.player)]);
  const rivals = s.factions.some((faction, i) => faction.alive && faction.kind === 'major' && !ours.has(i));
  s.outcome = !s.factions[s.player]?.alive ? 'lost' : rivals ? null : 'won';
  return s.outcome ? [{ type: 'gameOver', outcome: s.outcome }] : [];
}

/** Pacts that have run out are forgotten. */
function expirePacts(s: GameState): void {
  s.truces = s.truces.filter((pact) => pact.until > s.turn);
  s.refusals = s.refusals.filter((pact) => pact.until > s.turn);
}

function play(t: Turn): void {
  const { w, s, events } = t;
  // Not answering is an answer.
  for (const proposer of [...s.ceasefireOffers]) refuseCeasefire(w, s, proposer, s.player);
  for (const corps of [...s.corps]) march(t, corps);
  clashes(t);
  bombard(t);
  assaults(t);
  for (const corps of [...s.corps]) merge(t, corps);
  attrition(t);
  dropSmallCorps(t);
  recruit(t);
  repair(t);
  removeLost(t);
  settle(w, s);
  events.push(...w.rules.ai.diplomacy(w, s));
  events.push(...advanceRelations(w, s));
  s.turn++;
  expirePacts(s);
  const ended = expireAlliances(w, s);
  if (ended.length > 0) settle(w, s);
  events.push(...ended);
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
  const turn: Turn = { w: world, s, events: [], arrived: new Set(), assaulted: new Set(), shelled: new Set(), strained: new Set() };
  withCorpsIndex(s, () => play(turn));
  return { state: s, events: turn.events };
}
