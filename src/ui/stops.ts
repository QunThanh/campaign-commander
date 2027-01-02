import { openCalls } from '../core/calls.ts';
import { applyCommand, isHeld, orderProblem, type Command } from '../core/commands.ts';
import { isOpen } from '../core/council.ts';
import { allied, helpedBy, renewalRefused, truceBetween, warBetween } from '../core/diplomacy.ts';
import { planOf, voyageOf } from '../core/march.ts';
import { TAX_LEVELS } from '../core/packs/types.ts';
import { missingOf } from '../core/pledges.ts';
import { punishmentOf } from '../core/punish.ts';
import { isHome, payable, raiseProblem } from '../core/recruit.ts';
import { endingWith, hasOffered } from '../core/renewal.ts';
import type { World } from '../core/rules.ts';
import { holderOf, menOf, type Corps, type GameState, type Order, type TurnEvent } from '../core/state.ts';

// What stops the time, sorted into pop-ups: what each one shows and what can be done about it at once. The words are in words.ts.

/** In the order they are shown in. */
export const SCENES = ['offer', 'call', 'parley', 'vote', 'renew', 'surrender', 'lost', 'pledge', 'seceded', 'punished', 'war', 'tyranny', 'gone', 'held', 'riot', 'debt', 'deserted', 'vassal', 'apart', 'back', 'truce', 'sworn', 'allied', 'called'] as const;
export type SceneId = (typeof SCENES)[number];
/** What one pop-up tells: everything of one kind that came from one country. `other` is null when no other country has a part in it. `on`: the enemy in a war of `other` that the player is asked about. */
export interface Stop { scene: SceneId; other: number | null; on?: number; events: readonly TurnEvent[] }

/** Those that wait for a word of the player: silence counts as an answer, so nobody can do without them. */
const ASKING = ['offer', 'call', 'parley', 'vote'] as const;
export type OptionalScene = Exclude<SceneId, (typeof ASKING)[number]>;
const isOptional = (scene: SceneId): scene is OptionalScene => !ASKING.some((one) => one === scene);
export const OPTIONAL_SCENES: readonly OptionalScene[] = SCENES.filter(isOptional);
export const wantedStops = (stops: readonly Stop[], skipped: readonly OptionalScene[]): Stop[] => stops.filter(({ scene }) => !isOptional(scene) || !skipped.includes(scene));

export const needsAnswer = ({ scene }: Stop): boolean => scene === 'offer' || scene === 'call' || scene === 'parley';
/** Whether it is made anew from every state, not from an event: offers, calls, parleys, what ends after this turn, and votes with provinces that can still be won over. */
export const isFromState = ({ scene, events }: Stop): boolean => needsAnswer({ scene, other: null, events }) || scene === 'renew' || (scene === 'vote' && events.length === 0);

/** Whoever has just beaten a corps: what becomes of the beaten follows their fight in the list, with nothing in between. */
function victorOver(s: GameState, event: TurnEvent, events: readonly TurnEvent[]): number | null {
  const at = events.indexOf(event);
  const before = events.slice(0, Math.max(0, at)).findLast(({ type }) => type !== 'orderCancelled' && type !== 'destroyed');
  // Corps with engines also give up firing at a wall, which has nothing to do with a fight.
  if (event.type === 'orderCancelled' && s.corps.some(({ id, engines }) => id === event.corps && engines > 0)) return null;
  if (before?.type === 'clash') return before.winner === s.player ? null : before.winner;
  return before?.type === 'occupied' || before?.type === 'captured' ? before.by : null;
}

const otherOf = ([a, b]: readonly [number, number], me: number): number => (a === me ? b : a);
/** Whom the player has peace with when two countries sign one: the other one, or the enemy of whoever it has helped. */
function enemyIn(s: GameState, sides: readonly [number, number]): number {
  if (sides.includes(s.player)) return otherOf(sides, s.player);
  return sides.find((one) => truceBetween(s, s.player, one) && !allied(s, s.player, one)) ?? sides[1];
}

/** The pop-up an event belongs to, or null when it has none. */
function sceneOf(s: GameState, event: TurnEvent, events: readonly TurnEvent[]): [SceneId, number | null] | null {
  switch (event.type) {
    case 'warDeclared': return ['war', event.by];
    case 'becameEnemy': return ['war', event.faction];
    case 'punished': return ['punished', event.leader];
    // Too late for a warning.
    case 'tyrannyWarning': return events.some((other) => other.type === 'punished' && other.faction === event.faction) ? null : ['tyranny', null];
    case 'assault': {
      if (!event.won) return ['held', event.attacker];
      const taken = events.find((other) => (other.type === 'occupied' || other.type === 'captured') && other.province === event.province);
      return ['lost', taken && 'by' in taken ? taken.by : event.attacker];
    }
    case 'occupied': case 'captured': return ['lost', event.by];
    case 'destroyed': return ['gone', victorOver(s, event, events)];
    case 'orderCancelled': return s.corps.some(({ id }) => id === event.corps) ? ['back', victorOver(s, event, events)] : null;
    case 'ceasefire': return ['truce', enemyIn(s, event.sides)];
    case 'settled': return ['truce', enemyIn(s, [event.by, event.with])];
    case 'peace': return event.loser === s.player ? ['surrender', event.winner] : ['truce', enemyIn(s, [event.winner, event.loser])];
    case 'allianceEnded': return ['apart', otherOf(event.sides, s.player)];
    case 'annexStopped': return ['apart', event.of];
    case 'unrest': case 'riot': return ['riot', null];
    case 'seceded': return ['seceded', event.faction];
    case 'vassalRestless': case 'vassalLeft': return ['vassal', event.vassal];
    case 'voted': return ['vote', event.of];
    case 'allied': return ['allied', otherOf([event.by, event.with], s.player)];
    case 'sworn': return ['sworn', event.vassal];
    case 'splitOff': return ['truce', event.on === s.player ? event.from : event.on];
    case 'leftWar': return ['truce', event.on];
    // Allies of the enemy are told together with the own ones.
    case 'joinedWar': case 'callRefused': return ['called', event.on === s.player ? event.by : event.on];
    case 'pledgeDue': case 'pledgeBroken': return ['pledge', null];
    case 'indebted': return ['debt', null];
    case 'bankrupt': case 'deserted': return ['deserted', null];
    // Offers, calls and parleys are read from the state.
    default: return null;
  }
}

/**
 * The pop-ups for what stops the time. Offers, calls, parleys, open votes and what ends after this turn come from the state and not from the events, so that they are asked again after loading.
 * `events`: everything that happened in the turn, in its order.
 */
export function gatherStops(s: GameState, reasons: readonly TurnEvent[], events: readonly TurnEvent[] = reasons): Stop[] {
  if (s.outcome) return [];
  const stops = new Map<string, { scene: SceneId; other: number | null; events: TurnEvent[] }>();
  for (const event of reasons) {
    const found = sceneOf(s, event, events);
    if (!found) continue;
    const [scene, other] = found;
    const stop = stops.get(found.join()) ?? { scene, other, events: [] };
    stop.events.push(event);
    stops.set(found.join(), stop);
  }
  const offers = s.peaceOffers.map(({ from: other }): Stop => ({ scene: 'offer', other, events: [] }));
  const calls = openCalls(s).map(({ from: other, on }): Stop => ({ scene: 'call', other, on, events: [] }));
  const parleys = s.parleys.filter((parley) => isOpen(s, parley)).map(({ by: other, on }): Stop => ({ scene: 'parley', other, on, events: [] }));
  const votes = s.ballots.flatMap(({ by, of }): Stop[] => (by === s.player ? [{ scene: 'vote', other: of, events: [] }] : []));
  // Whoever has just said no is not asked again.
  const endings = endingWith(s, s.player).flatMap(({ kind, with: other }): Stop[] => (renewalRefused(s, s.player, other) && !hasOffered(s, other, kind) ? [] : [{ scene: 'renew', other, events: [] }]));
  return [...offers, ...calls, ...parleys, ...votes, ...endings, ...stops.values()].sort((a, b) => SCENES.indexOf(a.scene) - SCENES.indexOf(b.scene));
}

/** What others say to commands of the player and what has a pop-up: a peace that was asked for, a new ally, a new vassal, allies called to a war, those of the enemy that come at once, who goes on fighting or helps no more after a peace, the end of a war the player has helped in, and that others resent the player too much. A peace they offered is no news to whoever accepts it. */
export function answersTo(me: number, commands: readonly Command[], news: readonly TurnEvent[]): TurnEvent[] {
  const hasAsked = commands.some(({ type }) => type === 'proposeCeasefire' || type === 'negotiate');
  const hasCalled = commands.some(({ type }) => type === 'declareWar' || type === 'callAllies');
  const hasVoted = commands.some(({ type }) => type === 'answerParley');
  return news.filter((event) => {
    if (hasVoted && (event.type === 'ceasefire' || event.type === 'settled' || event.type === 'peace')) return event.resting?.includes(me) ?? false;
    if (event.type === 'tyrannyWarning') return event.faction === me;
    if (event.type === 'splitOff') return event.from === me || event.on === me;
    if (event.type === 'leftWar') return event.faction === me || event.by === me;
    if (event.type === 'joinedWar' && event.on === me) return true;
    if (event.type === 'joinedWar' || event.type === 'callRefused') return hasCalled && event.by === me;
    if (event.type === 'ceasefire' || event.type === 'settled') return hasAsked;
    if (event.type === 'allied') return event.accepted && event.by === me;
    return event.type === 'sworn' && event.lord === me;
  });
}

// ---------- What can be done ----------

export type Deed =
  /** Done at once, then the next pop-up. */
  | { type: 'command'; commands: readonly Command[] }
  /** These lead away from the pop-up. */
  | { type: 'centre'; province: number } | { type: 'corps'; corps: number } | { type: 'raise'; province: number }
  | { type: 'parley'; by: number; on: number }
  /** Opens the table for terms of a peace with a country. */
  | { type: 'terms'; faction: number }
  | { type: 'country'; faction: number } | { type: 'tax' } | { type: 'army' };
export type ActId = 'accept' | 'join' | 'decline' | 'agree' | 'fightOn' | 'divide' | 'buildPledge' | 'refuse' | 'goTo' | 'goToBorder' | 'guardBorder' | 'repair' | 'retake' | 'propose' | 'giveIn' | 'seeField' | 'renew' | 'raise' | 'army' | 'reorder' | 'improve' | 'seeCountry' | 'seeOwn' | 'lowerTax' | 'tax';
export interface StopAct { id: ActId; kind?: 'main' | 'danger'; deed: Deed }

/** The provinces a pop-up is about, each once. */
export const provincesOf = ({ events }: Stop): number[] =>
  [...new Set(events.flatMap((event) => (event.type === 'unrest' ? event.provinces : 'province' in event ? [event.province] : [])))];

/** Provinces that have come to the player from a country by a vote of the last turn, or have been won over since. */
export function joinedFrom(s: GameState, of: number): number[] {
  return s.owner.flatMap((owner, province) => {
    if (owner !== s.player + 1) return [];
    const changes = s.history.changes.filter((one) => one.province === province);
    const last = changes.at(-1);
    const before = changes.at(-2)?.owner ?? s.history.first[province];
    return last?.how === 'joined' && last.turn >= s.turn - 1 && before === of + 1 ? [province] : [];
  });
}

const ownCorps = (s: GameState): Corps[] => s.corps.filter(({ faction }) => faction === s.player);
export const menAt = (s: GameState, province: number): number => ownCorps(s).reduce((sum, corps) => (corps.at === province ? sum + menOf(corps) : sum), 0);

/** Provinces the player holds beside land another country holds. */
export function borderWith(w: World, s: GameState, other: number | null): number[] {
  if (other === null) return [];
  return s.owner.flatMap((_, province) => (isHeld(s, province) && w.graph.neighbours[province]?.some((next) => holderOf(s, next) === other + 1) ? [province] : []));
}

/** Where most men can be called up, or null when nobody can be. */
export function bestMuster(w: World, s: GameState): { province: number; men: number } | null {
  return s.owner.reduce<{ province: number; men: number } | null>((best, _, province) => {
    if (!isHome(s, s.player, province)) return best;
    const men = payable(w, s, province, 'infantry');
    if (men <= (best?.men ?? 0) || raiseProblem(w, s, s.player, province, 'infantry', men) !== null) return best;
    return { province, men };
  }, null);
}

/** The own corps that can take one of the provinces back: rather one without an order, then the first to arrive, then the strongest. */
export function retakerOf(w: World, s: GameState, stop: Stop): { corps: Corps; province: number } | null {
  const ways = provincesOf(stop).filter((province) => !isHeld(s, province)).flatMap((province) => ownCorps(s).flatMap((corps) => {
    const order: Order = { type: 'attack', to: province };
    const sent = { ...corps, order };
    // A voyage costs double wages, which the player is asked about first.
    if (orderProblem(w, s, corps, order) !== null || voyageOf(w, s, sent) !== null) return [];
    const plan = planOf(w, s, sent);
    return plan ? [{ corps, province, turns: plan.turns }] : [];
  }));
  const [best] = ways.sort((a, b) => Number(a.corps.order !== null) - Number(b.corps.order !== null) || a.turns - b.turns || menOf(b.corps) - menOf(a.corps) || a.corps.id - b.corps.id);
  return best ?? null;
}

/** Of several provinces the one whose people are least content. */
const worstOf = (s: GameState, provinces: readonly number[]): number | undefined => [...provinces].sort((a, b) => (s.stability[a] ?? 0) - (s.stability[b] ?? 0))[0];

/** At most three, the first is the main one. What cannot be done now is left out. */
export function stopActs(w: World, s: GameState, stop: Stop): StopAct[] {
  const { scene, other } = stop;
  // Only whether it is refused may be looked at: the rest would tell how the computer is going to answer.
  const isPossible = (command: Command) => applyCommand(w, s, command).problem === null;
  const order = (id: ActId, commands: readonly Command[]): StopAct[] => {
    const possible = commands.filter(isPossible);
    return possible.length > 0 ? [{ id, deed: { type: 'command', commands: possible } }] : [];
  };
  const centre = (id: ActId, province: number | undefined): StopAct[] => (province === undefined ? [] : [{ id, deed: { type: 'centre', province } }]);
  const lead = (id: ActId, deed: Deed): StopAct[] => [{ id, deed }];
  const improve = () => (other === null ? [] : order('improve', [{ type: 'effort', on: other, kind: 'improve' }]));
  const seeCountry = () => (other !== null && s.factions[other]?.alive ? lead('seeCountry', { type: 'country', faction: other }) : []);
  const raise = () => {
    const best = bestMuster(w, s);
    return best ? lead('raise', { type: 'raise', province: best.province }) : [];
  };

  const actsOf: Record<SceneId, () => StopAct[]> = {
    offer: () => (other === null ? [] : [...order('accept', [{ type: 'answerCeasefire', from: other, accept: true }]), ...order('refuse', [{ type: 'answerCeasefire', from: other, accept: false }])]),
    call: () => {
      const { on } = stop;
      if (other === null || on === undefined) return [];
      return [...order('join', [{ type: 'answerCall', from: other, on, accept: true }]), ...order('decline', [{ type: 'answerCall', from: other, on, accept: false }])];
    },
    parley: () => {
      const { on } = stop;
      const parley = s.parleys.find((one) => one.by === other && one.on === on);
      if (other === null || on === undefined || !parley) return [];
      const answer = (accept: boolean): Command => ({ type: 'answerParley', by: other, on, accept });
      const divide = lead('divide', { type: 'parley', by: other, on });
      // Whoever has won does not ask for a vote.
      if (parley.kind === 'demand') return [...divide, ...order('agree', [answer(true)])];
      return [...order('agree', [answer(true)]), ...order('fightOn', [answer(false)]), ...(parley.kind === 'terms' && !parley.isAnswer ? divide : [])];
    },
    called: seeCountry,
    war: () => {
      const border = borderWith(w, s, other);
      if (border.length === 0) return seeCountry();
      const idle = ownCorps(s).filter(({ at, order: given }) => given === null && border.includes(at));
      return [...centre('goToBorder', [...border].sort((a, b) => menAt(s, a) - menAt(s, b))[0]), ...order('guardBorder', idle.map(({ id }) => ({ type: 'order', corps: id, order: { type: 'defend' } })))];
    },
    punished: () => {
      const war = other === null ? undefined : warBetween(s, s.player, other);
      if (other === null || !war) return [];
      const [field] = [other, ...helpedBy(s, war, 0)].flatMap((one) => borderWith(w, s, one));
      return [...order('propose', [{ type: 'proposeCeasefire', to: other }]), { id: 'giveIn', kind: 'main', deed: { type: 'terms', faction: other } }, ...centre('seeField', field ?? s.factions[s.player]?.capital)];
    },
    tyranny: () => lead('seeOwn', { type: 'country', faction: s.player }),
    held: () => {
      const provinces = provincesOf(stop);
      return [...centre('goTo', provinces[0]), ...order('repair', provinces.filter((province) => !s.repairing[province]).map((province) => ({ type: 'toggleRepair', province })))];
    },
    lost: () => {
      const taker = retakerOf(w, s, stop);
      return [
        ...(taker ? order('retake', [{ type: 'order', corps: taker.corps.id, order: { type: 'attack', to: taker.province } }]) : []),
        ...(other === null ? [] : order('propose', [{ type: 'proposeCeasefire', to: other }])),
      ];
    },
    gone: () => [...raise(), ...lead('army', { type: 'army' })],
    back: () => stop.events.flatMap((event) => (event.type === 'orderCancelled' ? lead('reorder', { type: 'corps', corps: event.corps }) : [])).slice(0, 1),
    truce: () => [...improve(), ...seeCountry()],
    surrender: () => [...lead('seeOwn', { type: 'country', faction: s.player }), ...raise()],
    apart: () => [...improve(), ...seeCountry()],
    sworn: seeCountry,
    allied: seeCountry,
    riot: () => [...(s.factions[s.player]?.taxLevel === TAX_LEVELS[0] ? [] : order('lowerTax', [{ type: 'setTax', level: TAX_LEVELS[0] }])), ...centre('goTo', worstOf(s, provincesOf(stop)))],
    // While some can still be won over, each of them has its own two offers, and the flag leads to the country.
    vote: () => (isFromState(stop) ? [] : seeCountry()),
    renew: () => [...(other === null ? [] : order('renew', [{ type: 'renew', with: other }])), ...seeCountry()],
    pledge: () => {
      const provinces = provincesOf(stop);
      const next = provinces.flatMap((province) => missingOf(s, province).slice(0, 1).map((building): Command => ({ type: 'build', province, building })));
      return [...order('buildPledge', next), ...centre('goTo', provinces[0])];
    },
    seceded: () => [...centre('goTo', provincesOf(stop)[0]), ...seeCountry()],
    vassal: () => [...improve(), ...seeCountry()],
    debt: () => [...lead('tax', { type: 'tax' }), ...lead('army', { type: 'army' })],
    deserted: () => [...lead('tax', { type: 'tax' }), ...lead('army', { type: 'army' })],
  };
  // Staying out of a punishment costs nothing.
  const isFree = scene === 'call' && s.calls.some((call) => call.from === other && call.on === stop.on && punishmentOf(s, call) !== undefined);
  return actsOf[scene]().map((act, i, all) => {
    if (act.id === 'decline' && isFree) return act;
    if (act.id === 'refuse' || act.id === 'decline' || act.id === 'fightOn') return { ...act, kind: 'danger' };
    return i === 0 && !all.some(({ kind }) => kind === 'main') ? { ...act, kind: 'main' } : act;
  });
}
