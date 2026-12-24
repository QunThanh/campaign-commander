import type { Difficulty } from './packs/types.ts';

export type { Difficulty };

/** `lag` counts eras behind the campaign's. */
export interface Unit { class: string; lag: number; men: number }
export type Order = { type: 'attack' | 'move' | 'bombard'; to: number } | { type: 'defend' } | { type: 'merge'; into: number };
/** What a new corps is made of. */
export type CorpsKind = 'infantry' | 'cavalry' | 'siege';
export interface Corps {
  id: number;
  /** Faction index. */
  faction: number;
  number: number;
  at: number;
  cameFrom: number | null;
  units: Unit[];
  order: Order | null;
  /** Fighting for the province it was ordered to attack; it can no longer pull out. */
  engaged: boolean;
  resting: boolean;
  cutOffTurns: number;
  /** Battles won, hard ones counting for more, averaged over the men: it need not be whole. */
  wins: number;
  /** Siege engines. A corps that has any only fires at walls; how many of them work depends on its men. */
  engines: number;
  /** Men it had when it was raised or last merged, less those who starved, and how many of them are missing after battles. */
  full: number;
  lost: number;
}
export interface Faction { id: string; name: string; color: string; kind: 'major' | 'chieftain'; capital: number; alive: boolean; culture: string }

/** Values of one country, fixed when the war began. `killed` is the men it lost in this war. */
export interface Stake { land: Record<number, number>; capital: number; landPoints: number; men: number; killed: number }
/** stakes[i] belongs to sides[i] */
export interface War { sides: [number, number]; since: number; stakes: [Stake, Stake] }
/** A country works on its relations with another, up to and including the turn before `until`. */
export interface Effort { from: number; to: number; kind: 'improve' | 'provoke'; until: number }
export interface Pact { sides: [number, number]; until: number }

/** Plain data. Provinces and factions are indexes; only save files use their ids. */
export interface GameState {
  turn: number;
  random: number;
  difficulty: Difficulty;
  player: number;
  factions: Faction[];
  /** By province: 0 for nobody, otherwise faction index + 1. */
  owner: number[];
  occupier: number[];
  buildings: string[][];
  wall: number[];
  repairing: boolean[];
  /** Men holding land nobody owns. */
  garrison: number[];
  /** By province: people living there now, and what share of them belongs to which culture; no shares in a campaign without cultures. */
  people: number[];
  cultures: Record<string, number>[];
  corps: Corps[];
  nextCorpsId: number;
  wars: War[];
  alliances: Pact[];
  /** Friendliness of two countries, "lower index-higher index" -> -100 to 100. Pairs left out are as on the first day. */
  opinions: Record<string, number>;
  efforts: Effort[];
  truces: Pact[];
  /** Ceasefires turned down: [who asked, who refused], and until when not to ask again. */
  refusals: Pact[];
  /** Factions waiting for the player's answer this turn. */
  ceasefireOffers: number[];
  /** Faction -> turn it turned down an alliance with the player. */
  allianceAsked: Record<number, number>;
  builtTurn: number;
  outcome: 'won' | 'lost' | null;
}

/** What happened, for the interface to put into words. Factions and provinces are indexes; `null` stands for land nobody owns. */
/** `factions` of a fight is everybody who took part, noted when it happened: the beaten leave or die in the same turn. */
export type TurnEvent =
  | { type: 'marched'; corps: number; faction: number; from: number; to: number }
  | { type: 'clash'; province: number; winner: number; loser: number; factions: number[]; winnerLost: number; loserLost: number }
  | { type: 'assault'; province: number; attacker: number; defender: number | null; factions: number[]; won: boolean; attackersLost: number; defendersLost: number; wall: number; joint: number }
  | { type: 'bombarded'; province: number; by: number; factions: number[]; damage: number; wall: number }
  | { type: 'captured'; province: number; by: number; from: number | null }
  | { type: 'occupied'; province: number; by: number; from: number }
  | { type: 'liberated'; province: number; owner: number; by: number }
  | { type: 'chieftainJoined'; faction: number; by: number; provinces: number[]; men: number }
  | { type: 'merged'; corps: number; into: number; faction: number; province: number }
  | { type: 'attrition'; corps: number; faction: number; province: number; lost: number; cutOff: boolean; surrounded: boolean }
  /** A corps with too few men left took its engines away from the enemy. */
  | { type: 'retreated'; corps: number; faction: number; from: number; to: number }
  | { type: 'destroyed'; corps: number; faction: number; province: number }
  | { type: 'wallRepaired'; province: number }
  | { type: 'orderCancelled'; corps: number; faction: number; province: number }
  | { type: 'warDeclared'; by: number; on: number; just: boolean }
  /** `by` is null when the alliance has run its time. */
  | { type: 'allianceEnded'; sides: [number, number]; by: number | null }
  | { type: 'effortEnded'; by: number; on: number; kind: Effort['kind'] }
  | { type: 'allied'; by: number; with: number; accepted: boolean }
  | { type: 'ceasefireOffered'; by: number; to: number; refused: boolean }
  | { type: 'ceasefire'; sides: [number, number] }
  | { type: 'peace'; winner: number; loser: number; provinces: number[]; men: number }
  | { type: 'eliminated'; faction: number }
  | { type: 'gameOver'; outcome: 'won' | 'lost' };

export const menOf = (corps: Pick<Corps, 'units'>): number => corps.units.reduce((sum, unit) => sum + unit.men, 0);
/** Who controls a province now: the occupier when there is one, else the owner. Same numbering as `owner`. */
export const holderOf = (s: GameState, province: number): number => s.occupier[province] || (s.owner[province] ?? 0);

export function corpsByProvince(s: GameState): Map<number, Corps[]> {
  const found = new Map<number, Corps[]>();
  for (const corps of s.corps) {
    const list = found.get(corps.at);
    if (list) list.push(corps);
    if (!list) found.set(corps.at, [corps]);
  }
  return found;
}

const indexes = new WeakMap<GameState, Map<number, Corps[]>>();
const NONE: readonly Corps[] = [];

/**
 * Makes corpsAt() instant while `run` works. Inside, corps may only be moved, added and removed
 * with the functions below; anything else would leave the index out of date.
 */
export function withCorpsIndex<T>(s: GameState, run: () => T): T {
  if (indexes.has(s)) return run();
  indexes.set(s, corpsByProvince(s));
  try {
    return run();
  } finally {
    indexes.delete(s);
  }
}

/** Corps standing in a province. The list is a snapshot: moving corps does not change it. */
export function corpsAt(s: GameState, province: number): readonly Corps[] {
  const index = indexes.get(s);
  if (index) return index.get(province) ?? NONE;
  return s.corps.filter((corps) => corps.at === province);
}

function take(s: GameState, corps: Corps): void {
  const index = indexes.get(s);
  index?.set(corps.at, (index.get(corps.at) ?? []).filter((other) => other !== corps));
}

function put(s: GameState, corps: Corps): void {
  const index = indexes.get(s);
  index?.set(corps.at, [...(index.get(corps.at) ?? []), corps].sort((a, b) => a.id - b.id));
}

export function moveCorps(s: GameState, corps: Corps, to: number): void {
  take(s, corps);
  corps.at = to;
  put(s, corps);
}

export function addCorps(s: GameState, corps: Corps): void {
  s.corps.push(corps);
  put(s, corps);
}

export function removeCorps(s: GameState, corps: Corps): void {
  s.corps = s.corps.filter((other) => other !== corps);
  take(s, corps);
}

/** The lowest corps number a faction is not using. */
export function freeNumber(s: GameState, faction: number): number {
  const used = new Set(s.corps.filter((corps) => corps.faction === faction).map((corps) => corps.number));
  let number = 1;
  while (used.has(number)) number++;
  return number;
}

const WINS_PRECISION = 1000;
/** Without this, corps of equal experience could lose their rank to an inexact sum. */
export const roundWins = (wins: number): number => Math.round(wins * WINS_PRECISION) / WINS_PRECISION;

/** Adds men who have won `wins` battles to the unit of the same class and age, or as a new unit. */
export function addUnit(corps: Corps, unit: Unit, wins: number): void {
  if (unit.men <= 0) return;
  const before = menOf(corps);
  corps.wins = roundWins((corps.wins * before + wins * unit.men) / (before + unit.men));
  const same = corps.units.find((own) => own.class === unit.class && own.lag === unit.lag);
  if (same) same.men += unit.men;
  if (!same) corps.units.push({ ...unit });
}

/** A corps without orders, with the next id and number. It still has to be added with addCorps(). */
export function newCorps(s: GameState, faction: number, at: number, units: Unit[], engines = 0): Corps {
  return { id: s.nextCorpsId++, faction, number: freeNumber(s, faction), at, cameFrom: null, units, order: null, engaged: false, resting: false, cutOffTurns: 0, wins: 0, engines, full: menOf({ units }), lost: 0 };
}
