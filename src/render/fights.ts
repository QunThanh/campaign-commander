import { friendly, relationOf, type Relation } from '../core/diplomacy.ts';
import { planOf } from '../core/march.ts';
import type { World } from '../core/rules.ts';
import { holderOf, isSea, menOf, withCorpsIndex, type Corps, type GameState, type TurnEvent } from '../core/state.ts';
import { RELATION_ORDER, singleCard, totalCard, unknownCard, type CardItem } from './scene.ts';

/** One side of a fight. */
export interface Party {
  relation: Relation;
  /** As it stood on the map before the turn: "?" where the player saw nothing, null when it is known that no corps was there. */
  card: CardItem | null;
  /** Own and allied corps, whose cards leave their places for the scene. */
  corps: readonly number[];
  /** Where it came from; null when it stood there already or came from out of sight. */
  from: number | null;
  rides: boolean;
  /** Null when the player is not told. */
  lost: number | null;
  /** Which cards are theirs once the turn is over, when they may have changed sides or made peace: own and allied corps, and what the others are to the player. */
  now: { corps: readonly number[]; relations: readonly Relation[] };
}
/** Engines that fired at the wall. */
export interface Siege {
  hurt: number;
  breaks: boolean;
  /** Somebody attacked in the same turn. */
  storms: boolean;
  by: Relation;
  /** Where they stand; null when out of sight. */
  engines: number | null;
}
/** What there is to show of the fights in one place. It holds nothing the player may not know. */
export interface Fight {
  place: number;
  atSea: boolean;
  /** Null when only engines fire. */
  attacker: Party | null;
  defender: Party;
  attackerWon: boolean;
  siege: Siege | null;
}

type EventOf<T extends TurnEvent['type']> = Extract<TurnEvent, { type: T }>;
type Battle = EventOf<'clash'> | EventOf<'assault'>;
type FightEvent = Battle | EventOf<'bombarded'>;
interface Side {
  leader: number | null;
  corps: Corps[];
  /** Those whose cards are shown here and not in another scene of the turn. */
  shown: Corps[];
}
/** What happened in one place, and who was there. */
interface Scene { place: number; all: readonly FightEvent[]; here: Corps[] }

const isFight = (event: TurnEvent): event is FightEvent => event.type === 'clash' || event.type === 'assault' || event.type === 'bombarded';
const isBattle = (event: FightEvent): event is Battle => event.type !== 'bombarded';
const sum = (all: readonly number[]): number => all.reduce((total, one) => total + one, 0);

/** Who has lost how many, in one battle. */
const lossesOf = (event: Battle): { faction: number | null; lost: number }[] =>
  event.type === 'clash'
    ? [{ faction: event.winner, lost: event.winnerLost }, { faction: event.loser, lost: event.loserLost }]
    : [{ faction: event.attacker, lost: event.attackersLost }, { faction: event.defender, lost: event.defendersLost }];

/** Whether a corps was in a place in the turn after `s`: it stood there and stayed, or its way of that turn leads there. */
function isAt(w: World, s: GameState, corps: Corps, place: number): boolean {
  const plan = planOf(w, s, corps);
  const [first] = plan?.stops ?? [];
  if (!plan || !first || first.turn > 1) return corps.at === place;
  const way = plan.path.slice(0, plan.path.indexOf(first.at) + 1);
  if (corps.at !== place) return way.includes(place);
  // It waits at the border of what it attacks, else it has left.
  return corps.order?.type === 'attack' && corps.order.to === way[1];
}

/** The scenes of a turn, one for each place, in the order in which they began: only of fights with own, allied or vassal troops. `before` is the state the turn began with, `after` the one it has led to. */
export function fightsOf(world: World, before: GameState, events: readonly TurnEvent[], after: GameState = before): Fight[] {
  const isOurs = (faction: number | null): boolean => faction !== null && friendly(before, before.player, faction);
  const isSeen = (place: number): boolean => world.rules.vision.sees(world, before, before.player, place) !== 'nothing';
  const { cavalryClass } = world.bundle.balance;

  /** Corps with the same one share a card on the map: own ones have their own, others one for each place and country. */
  const cardIdOf = ({ id, at, faction }: Corps): string => (isOurs(faction) ? `${id}` : `${at}/${faction}`);

  const cardOf = ({ leader, corps, shown }: Side, place: number, isAttacker: boolean): CardItem | null => {
    const own = shown.filter(({ faction }) => isOurs(faction)).sort((a, b) => RELATION_ORDER.indexOf(relationOf(before, a.faction)) - RELATION_ORDER.indexOf(relationOf(before, b.faction)));
    const [first] = own;
    if (first) return own.length === 1 ? singleCard(world, before, first) : totalCard(world, before, first.at, first.faction, own);
    if (leader === null || isOurs(leader)) return null;

    const holder = holderOf(before, place) - 1;
    const isAtHome = !isAttacker && holder >= 0 && friendly(before, leader, holder);
    const places = new Set([...corps.map(({ at }) => at), ...(isAtHome ? [place] : [])]);
    if ([...places].some((one) => !isSeen(one)) || (isAttacker && corps.length === 0)) return unknownCard(place, relationOf(before, leader), false);
    if (shown.length === 0) return null;
    const stacks = new Set(shown.map(cardIdOf));
    return totalCard(world, before, shown[0]?.at ?? place, leader, before.corps.filter((one) => stacks.has(cardIdOf(one))));
  };

  const nowOf = ({ leader, shown }: Side): Party['now'] => {
    const ids = new Set(shown.map(({ id }) => id));
    const left = after.corps.filter(({ id }) => ids.has(id));
    const isMine = (faction: number) => friendly(after, after.player, faction);
    const others = [...(leader === null ? [] : [leader]), ...left.map(({ faction }) => faction)].filter((faction) => !isMine(faction));
    return { corps: left.flatMap(({ id, faction }) => (isMine(faction) ? [id] : [])), relations: [...new Set(others.map((faction) => relationOf(after, faction)))] };
  };

  const partyOf = (side: Side, place: number, isAttacker: boolean, lost: number | null): Party => {
    const card = cardOf(side, place, isAttacker);
    const own = side.shown.filter(({ faction }) => isOurs(faction));
    const [main] = [...side.corps].sort((a, b) => menOf(b) - menOf(a));
    const isKnown = own.length > 0 || (card !== null && card.men !== null);
    return {
      relation: card?.relation ?? (side.leader === null ? 'other' : relationOf(before, side.leader)), card, corps: own.map(({ id }) => id),
      from: main && isKnown && main.at !== place ? main.at : null, rides: card?.image?.startsWith(`${cavalryClass}-`) ?? false, lost, now: nowOf(side),
    };
  };

  const hasScene = (all: readonly FightEvent[]): boolean => all.some((event) => !isBattle(event) || lossesOf(event).some(({ lost }) => lost > 0));

  const corpsAt = (place: number, all: readonly FightEvent[]): Corps[] => {
    const factions = new Set(all.flatMap((event) => event.factions));
    return before.corps.filter((corps) => factions.has(corps.faction) && isAt(world, before, corps, place));
  };

  /** Which place has which card: a corps may fight where it attacks and at home in the same turn, but no card is in two scenes. */
  const shareCards = (scenes: readonly Scene[]): Map<string, number> => {
    const best = new Map<string, { place: number; worth: number }>();
    for (const { place, all, here } of scenes) for (const corps of here) {
      const isAttacking = corps.order?.type === 'attack' && corps.order.to === place;
      const worth = isAttacking ? 2 : Number(all.some(isBattle));
      const id = cardIdOf(corps);
      if (worth > (best.get(id)?.worth ?? -1)) best.set(id, { place, worth });
    }
    return new Map([...best].map(([id, { place }]) => [id, place]));
  };

  const fightAt = ({ place, all, here }: Scene, cards: ReadonlyMap<string, number>): Fight => {
    const battles = all.filter(isBattle);
    const last = battles.at(-1);
    const fire = all.find((event) => event.type === 'bombarded');
    const factions = new Set(all.flatMap((event) => event.factions));
    const sideOf = (leader: number | null): Side => {
      const corps = leader === null ? [] : here.filter(({ faction }) => friendly(before, faction, leader));
      return { leader, corps, shown: corps.filter((one) => cards.get(cardIdOf(one)) === place) };
    };
    const siege: Siege | null = fire ? {
      hurt: fire.damage, breaks: fire.wall <= 0, storms: battles.some(({ type }) => type === 'assault'), by: relationOf(before, fire.by),
      engines: before.corps.find(({ faction, order, at }) => factions.has(faction) && order?.type === 'bombard' && order.to === place && (isOurs(faction) || isSeen(at)))?.at ?? null,
    } : null;
    const about = { place, atSea: isSea(before, place), siege };
    if (!last) {
      const holder = holderOf(before, place) - 1;
      return { ...about, attacker: null, defender: partyOf(sideOf(holder < 0 ? null : holder), place, false, null), attackerWon: false };
    }

    const stood = ({ corps }: Side): boolean => corps.some(({ at }) => at === place);
    /** The side that attacks, the one that defends, and whether the first one has won. */
    const sides = (): [Side, Side, boolean] => {
      if (last.type === 'assault') return [sideOf(last.attacker), sideOf(last.defender), last.won];
      const [winner, loser] = [sideOf(last.winner), sideOf(last.loser)];
      return stood(winner) && !stood(loser) ? [loser, winner, false] : [winner, loser, true];
    };
    const [attacker, defender, attackerWon] = sides();
    const isOurSide = (side: Side): boolean => isOurs(side.leader) || side.corps.some(({ faction }) => isOurs(faction));
    const lostBy = (side: Side): number | null => {
      const told = battles.filter((event) => isOurSide(side) || event.factions.includes(before.player));
      if (told.length === 0) return null;
      const isMeant = (faction: number | null) => (isOurSide(side) ? faction !== null && side.leader !== null && friendly(before, faction, side.leader) : !isOurs(faction));
      return sum(told.flatMap(lossesOf).map(({ faction, lost }) => (isMeant(faction) ? lost : 0)));
    };
    return { ...about, attacker: partyOf(attacker, place, true, lostBy(attacker)), defender: partyOf(defender, place, false, lostBy(defender)), attackerWon };
  };

  return withCorpsIndex(before, () => {
    const places = new Map<number, FightEvent[]>();
    for (const event of events) {
      if (isFight(event) && event.factions.some(isOurs)) places.set(event.province, [...(places.get(event.province) ?? []), event]);
    }
    const scenes = [...places].flatMap(([place, all]): Scene[] => (hasScene(all) ? [{ place, all, here: corpsAt(place, all) }] : []));
    const cards = shareCards(scenes);
    return scenes.map((scene) => fightAt(scene, cards));
  });
}
