import type { Difficulty, TaxLevel } from './packs/types.ts';
import type { Choice } from './story.ts';

export type { Difficulty };

/** `lag` counts eras behind the campaign's. */
export interface Unit { class: string; lag: number; men: number }
/** Engines that wait fire again only once the wall is whole. */
export type Order = { type: 'attack' | 'move'; to: number } | { type: 'bombard'; to: number; waits?: true } | { type: 'defend' } | { type: 'merge'; into: number };
/** What a new corps is made of. */
export type CorpsKind = 'infantry' | 'cavalry' | 'siege';
export interface Corps {
  id: number;
  /** Faction index. */
  faction: number;
  number: number;
  /** Where it stands: a province, or a sea zone (see places.ts). */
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
  /** The most men it can be filled up to: those it was raised with, whatever it has lost since. */
  raised: number;
  /** Province -> weight of the men who were called up there. Not a number of men: losses and recovery leave it alone. */
  homes: Record<number, number>;
}
/** The map keeps the owner of a province in one byte, and 0 stands for nobody. */
export const MAX_FACTIONS = 255;

/** A flag the player has put together: ids of the flag kit in the symbols pack, and colours. The cloth has the colour of the country. */
export interface OwnFlag { design: string; emblem: string | null; second: string; ink: string }
export interface Faction {
  id: string;
  name: string;
  color: string;
  kind: 'major' | 'chieftain';
  capital: number;
  alive: boolean;
  culture: string;
  /** Whole. Below 0 is what the country owes: then nothing can be paid for. Chieftains have none and need none. */
  money: number;
  taxLevel: TaxLevel;
  /** The level that was last collected and for how many turns on end, counted up to `taxTurns` of the rules: only then may another one follow. */
  taxed: { level: TaxLevel; turns: number };
  /** Founded by provinces that broke away. */
  isRebel: boolean;
  /** The country it obeys, as a faction index. A lord obeys nobody itself. */
  lord: number | null;
  /** For how many turns on end a vassal has had a reason to leave its lord. */
  restless: number;
  /** The turn it became the vassal of its lord, or 0 without a lord and when that is not known. */
  sworn: number;
  /** Turns in a row that ended with less than no money. */
  debt: number;
  /** Whether it owed more after the last turn than before. */
  isSinking: boolean;
  /** What it has left to begin something with other countries. */
  tickets: number;
  /** From 0 to 100, with two decimals: how much everybody resents its conquests. Counted for the head of a group only. */
  tyranny: number;
  /** Only of a country the player has founded. */
  king?: string;
  flag?: OwnFlag;
}

/** A country buys provinces of another one, turn by turn: `left` payments of `perTurn` are still to come, then they vote. `prices`: what each of them costs, by province. */
export interface Annexation { by: number; of: number; left: number; perTurn: number; prices: Record<number, number> }
/** `of` has agreed to let its land vote on joining `by`, and need not be asked again. */
export interface Consent { by: number; of: number; /** What each province cost when they agreed: that stays its price. Missing in older games. */ prices?: Record<number, number> }
/** A province that has voted against joining `by`: how many percent were for it, its price, and what its people would join for. */
export interface OpenProvince { province: number; percent: number; price: number; wishes: string[] }
/** A vote of this turn that `by` can still turn around. `bought`: percents paid for so far, in all provinces together. */
export interface Ballot { by: number; of: number; bought: number; open: OpenProvince[] }
/** Buildings the owner of a province has promised to its people, and the turns left for all of them. */
export interface Pledge { wishes: string[]; left: number }
/** Why it ended early: no money, no friendliness, no longer a vassal, taken by somebody else, or given up. */
export type AnnexStop = 'money' | 'cold' | 'left' | 'lost' | 'cancelled';

/** What is being built in a province: `left` of its `turns` are still to go. `paid` is what it cost, whatever the price is now. */
export interface Work { building: string; left: number; turns: number; paid: number }

/** The people of a province take on the culture of its owner: `from` are the shares of the others when it began, `left` turns remain. */
export interface Assimilation { left: number; from: Record<string, number> }

/** Values of one country, fixed when the war began. `killed` is the men it lost in this war, `killedBy` how many of them to which helper of the other side. */
export interface Stake { land: Record<number, number>; capital: number; landPoints: number; men: number; killed: number; killedBy: Record<number, number> }
/** A country that fights in the war of another one. `men`: how many it had when it joined, `lost`: how many of them since; `against`: how many times in a row it has voted against peace. */
export interface Helper { faction: number; men: number; lost: number; against: number }
/** What a helper gets from the loser of a war. `men`: only the player may ask for them. */
export interface Share { faction: number; provinces: number[]; money: number; men?: number }
/** stakes[i] and helpers[i] belong to sides[i], the main countries. `quiet`: from which turn on each side may vote on peace again. `isUnjust`: sides[0] declared it without a reason. `isPunitive`: sides[0] and its helpers punish sides[1], see punish.ts. */
export interface War { sides: [number, number]; since: number; stakes: [Stake, Stake]; helpers: [Helper[], Helper[]]; quiet: [number, number]; isUnjust?: true; isPunitive?: true }
/** An ally asks the player to fight against `on` as well, or the leader of those who punish `on` does. */
export interface Call { from: number; on: number }
/** A country works on its relations with another, up to and including the turn before `until`. */
export interface Effort { from: number; to: number; kind: 'improve' | 'provoke'; until: number }
export interface Pact { sides: [number, number]; until: number }
/** `isRenewal`: they were asked to go on with an alliance or a peace; `isCall`: to join a war; all other questions are alike. */
export interface Refusal extends Pact { isRenewal?: true; isCall?: true }
/** `since`: the turn it began; making it longer changes nothing about that. */
export interface Alliance extends Pact { since: number }

/** `owner` as in the state. Land joins when its country is annexed; everything else is taken. */
export interface OwnerChange { turn: number; province: number; owner: number; how: 'taken' | 'joined' }
/** Who owned what on turn `since`, and every change after it. */
export interface History { since: number; first: number[]; changes: OwnerChange[] }

/** What a country wants for peace, as seen by itself: provinces it takes and gives, and money it gets, or pays when below 0. */
export interface Terms { take: number[]; give: number[]; money: number; /** Money for its helpers on top of `money`; the land they get is what they occupy. */ helped?: Payment[] }
export interface Payment { faction: number; money: number }
/** What can go on when its time is over. */
export type PactKind = 'alliance' | 'truce';
/** Without `terms` a white peace is offered. */
export interface PeaceOffer { from: number; terms: Terms | null }

/** What the winner of a war wants. `vassal`: the loser has to obey it. `shares`: what its helpers get, in the order they are served. */
export interface Demand { provinces: number[]; men: number; money: number; vassal?: boolean; shares?: Share[] }
/**
 * A country the player helps wants to end its war with `on`, and waits one turn for the vote of the player, who may also share anew.
 * `terms` as seen by `by`; `isAnswer`: the enemy has asked, so it is signed as soon as the side agrees. A demand needs no vote.
 */
export interface Parley { by: number; on: number; kind: 'white' | 'terms' | 'demand'; terms: Terms | null; demand: Demand | null; isAnswer: boolean }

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
  /** Whether walls of the player that fall are put up again without an order. */
  autoRepair: boolean;
  /** By province, from 0 to 1: the share of the militia that engines have worn down. */
  militiaLost: number[];
  /** By province: what its holder is building there. */
  works: (Work | null)[];
  /** By province, from 0 to 100: how content the people are with their lord. */
  stability: number[];
  assimilation: (Assimilation | null)[];
  /** By province: the worst that has happened there while its owner is at war, one of SCAR. Whoever takes it by war has to live with it. */
  scars: number[];
  /** Men holding land nobody owns. */
  garrison: number[];
  /** By province: people living there now, and what share of them belongs to which culture; no shares in a campaign without cultures. */
  people: number[];
  /** The most people each province has ever had. */
  peak: number[];
  cultures: Record<string, number>[];
  corps: Corps[];
  nextCorpsId: number;
  wars: War[];
  alliances: Alliance[];
  /** Friendliness of two countries, "lower index-higher index" -> -100 to 100. Pairs left out are as on the first day. */
  opinions: Record<string, number>;
  efforts: Effort[];
  /** The oldest comes first and is paid first. */
  annexations: Annexation[];
  consents: Consent[];
  /** Gone when the turn ends. */
  ballots: Ballot[];
  /** By province. */
  pledges: (Pledge | null)[];
  truces: Pact[];
  /** What was turned down: [who asked, who refused], and until when not to ask again. */
  refusals: Refusal[];
  /** Offers of peace waiting for the player's answer this turn, one of each country. */
  peaceOffers: PeaceOffer[];
  /** Allies waiting for the player to join a war of theirs. Not answering this turn is a no. */
  calls: Call[];
  parleys: Parley[];
  /** Countries of the computer that would go on with what they and the player agreed, in its last turn. */
  renewals: { by: number; kind: PactKind }[];
  /** Faction -> turn it turned down an alliance with the player. */
  allianceAsked: Record<number, number>;
  outcome: 'won' | 'lost' | null;
  /** Advantages of the player, ids of `boons` in the balance; the same one may be there twice. Ask for them with boonOf() and cutOf(). */
  boons: string[];
  /** What the player chose in the stories before the campaign, in order. Only told again; the boons are what counts. */
  story: Choice[];
  /** Written by changeHands(), and only told at the end. */
  history: History;
}

export type TyrannyReason = 'war' | 'unjustWar' | 'land';

/** What happened, for the interface to put into words. Factions and provinces are indexes; `null` stands for land nobody owns. */
/** `factions` of a fight is everybody who took part, noted when it happened: the beaten leave or die in the same turn. */
export type TurnEvent =
  | { type: 'marched'; corps: number; faction: number; from: number; to: number }
  | { type: 'clash'; province: number; winner: number; loser: number; factions: number[]; winnerLost: number; loserLost: number }
  | { type: 'assault'; province: number; attacker: number; defender: number | null; factions: number[]; won: boolean; attackersLost: number; defendersLost: number; wall: number; joint: number; /** Some of them came from the sea. */ landed: boolean }
  /** `share` is what every corps behind the wall lost, `men` and `militia` how many that were. Nobody but the holder may be told the numbers. */
  | { type: 'bombarded'; province: number; by: number; holder: number; factions: number[]; damage: number; wall: number; share: number; men: number; /** How many of them were the player's. */ own: number; militia: number }
  | { type: 'captured'; province: number; by: number; from: number | null }
  | { type: 'occupied'; province: number; by: number; from: number }
  | { type: 'liberated'; province: number; owner: number; by: number }
  | { type: 'chieftainJoined'; faction: number; by: number; provinces: number[]; men: number }
  | { type: 'merged'; corps: number; into: number; faction: number; province: number }
  | { type: 'attrition'; corps: number; faction: number; province: number; lost: number; cutOff: boolean; surrounded: boolean }
  /** Less than no money after the wages, for that many turns; after more than `limit` the country is bankrupt. */
  | { type: 'indebted'; faction: number; turns: number; limit: number }
  /** The first turn of being bankrupt. */
  | { type: 'bankrupt'; faction: number }
  /** Men of a bankrupt country who left for good. */
  | { type: 'deserted'; faction: number; men: number }
  /** A corps with too few men left took its engines away from the enemy. */
  | { type: 'retreated'; corps: number; faction: number; from: number; to: number }
  | { type: 'destroyed'; corps: number; faction: number; province: number }
  | { type: 'wallRepaired'; province: number }
  | { type: 'built'; province: number; building: string; by: number }
  /** The people of a province no longer obey, or obey again. */
  | { type: 'riot' | 'calmed'; province: number }
  /** Provinces have left their lords and founded a country; `province` is its capital. */
  | { type: 'seceded'; province: number; faction: number; from: number[]; provinces: number[] }
  /** All people of a province are of the culture of its owner now. */
  | { type: 'assimilated'; province: number }
  /** What the player has to expect in a few turns if nothing changes. */
  | { type: 'unrest'; provinces: number[]; to: 'riot' | 'secession' }
  | { type: 'orderCancelled'; corps: number; faction: number; province: number }
  | { type: 'warDeclared'; by: number; on: number; just: boolean }
  /** An ally of `by` has come into its war against `on`, or has said no. */
  | { type: 'joinedWar' | 'callRefused'; faction: number; by: number; on: number }
  /** A side has voted on peace with `on`; `for` includes its main country `by`. Nobody else may be told. */
  | { type: 'council'; by: number; on: number; for: number[]; against: number[]; passed: boolean }
  /** It did not want the peace `from` has made, and has a war of its own now. */
  | { type: 'splitOff'; faction: number; from: number; on: number }
  /** It has made peace with `on`, so it helps `by` no more. */
  | { type: 'leftWar'; faction: number; by: number; on: number }
  /** The player is asked to. */
  | { type: 'called'; by: number; to: number; on: number }
  /** `by` is null when the alliance has run its time. */
  | { type: 'allianceEnded'; sides: [number, number]; by: number | null }
  | { type: 'effortEnded'; by: number; on: number; kind: Effort['kind'] }
  | { type: 'allied'; by: number; with: number; accepted: boolean }
  /** Somebody asked to go on with an alliance or a peace that was about to end. */
  | { type: 'renewed'; by: number; with: number; kind: PactKind; accepted: boolean }
  /** A country obeys another one now; `left` are the allies it had to leave. */
  | { type: 'sworn'; lord: number; vassal: number; isForced: boolean; left: number[] }
  | { type: 'vassalRefused'; lord: number; by: number }
  /** Let go by its lord, or gone because it was `strong` enough or its feelings too `cold`. */
  | { type: 'vassalLeft'; lord: number; vassal: number; why: 'released' | 'strong' | 'cold' | 'lordGone' }
  /** It will leave its lord in `left` turns if nothing changes. */
  | { type: 'vassalRestless'; lord: number; vassal: number; why: 'strong' | 'cold'; left: number; isWarning: boolean }
  /** A country without a war of its own with the player is its enemy now, through the war between `ours` and `theirs`. */
  | { type: 'becameEnemy'; faction: number; ours: number; theirs: number }
  | { type: 'annexStarted' | 'annexRefused'; by: number; of: number }
  | { type: 'annexStopped'; by: number; of: number; why: AnnexStop }
  /** Provinces of `of` have voted on joining `by`. */
  /** `percents` says how many were for it in each of the provinces that `joined`, in the same order. */
  | { type: 'voted'; by: number; of: number; joined: number[]; against: number[]; percents: number[] }
  /** A province that was against it has joined after all, for money or for a promise. */
  | { type: 'persuaded'; by: number; of: number; province: number; how: 'paid' | 'pledged' }
  | { type: 'pledgeKept'; province: number }
  /** `by` is who had promised; the province may have left it since. */
  | { type: 'pledgeBroken'; province: number; by: number }
  | { type: 'pledgeDue'; province: number; left: number }
  | { type: 'annexed'; by: number; of: number; provinces: number[]; men: number }
  /** Without `terms` it is a white peace. */
  | { type: 'ceasefireOffered'; by: number; to: number; refused: boolean; terms: Terms | null }
  /** A white peace: all land went back, and `payer` paid for having lost more of it. */
  | { type: 'ceasefire'; sides: [number, number]; payer: number | null; money: number; /** How much of it went to helpers. */ shares?: Payment[]; /** Those who have helped either side and have peace as well. */ resting?: number[] }
  /** A negotiated peace, as seen by `by`: what it took, what it gave, and the money it got, or paid when below 0. */
  | { type: 'settled'; by: number; with: number; take: number[]; give: number[]; money: number; helped?: Payment[]; /** What of `take` and `give` went to helpers. */ lands?: { faction: number; provinces: number[] }[]; resting?: number[] }
  | { type: 'peace'; winner: number; loser: number; provinces: number[]; men: number; money: number; vassal?: boolean; /** What its helpers got, if anything. */ shares?: Share[]; resting?: number[] }
  /** It is resented more, by that much. */
  | { type: 'tyranny'; faction: number; by: number; why: TyrannyReason }
  /** It has come close to being punished. */
  | { type: 'tyrannyWarning'; faction: number }
  /** Others have gone to war together against it. */
  | { type: 'punished'; faction: number; leader: number; helpers: number[] }
  /** Those who punish `on` have another leader, since the one before is gone or obeys somebody. */
  | { type: 'leads'; faction: number; on: number }
  | { type: 'eliminated'; faction: number }
  | { type: 'gameOver'; outcome: 'won' | 'lost' };

export const menOf = (corps: Pick<Corps, 'units'>): number => corps.units.reduce((sum, unit) => sum + unit.men, 0);
/** Points of a wall without any damage. */
export const FULL_WALL = 100;
/** Who controls a province now: the occupier when there is one, else the owner. Same numbering as `owner`. */
export const holderOf = (s: GameState, province: number): number => s.occupier[province] || (s.owner[province] ?? 0);

/** Whether a place is a sea zone: they come after the provinces, and only provinces have an owner. */
export const isSea = (s: Pick<GameState, 'owner'>, place: number): boolean => place >= s.owner.length;

/** What a war can do to a province, from nothing to being stormed. */
export const SCAR = { none: 0, fought: 1, stormed: 2 } as const;
/** Remembers what has happened in a province, unless it has seen worse. Nothing stays at sea. */
export function scar(s: GameState, province: number, level: 1 | 2): void {
  if (isSea(s, province)) return;
  s.scars[province] = Math.max(s.scars[province] ?? SCAR.none, level);
}

/**
 * The only way land changes its owner or occupier once a game runs (numbers as in `owner`).
 * Whatever its last holder was doing there is lost, its militia is whole again, and a new owner starts with content people,
 * unless `stability` says otherwise, and without the scars of the war.
 */
export function changeHands(s: GameState, province: number, to: { owner?: number; occupier?: number; how?: OwnerChange['how']; stability?: number }): void {
  const [holder, owner] = [holderOf(s, province), s.owner[province]];
  if (to.owner !== undefined && to.owner !== owner) [s.stability[province], s.scars[province]] = [to.stability ?? 100, SCAR.none];
  s.owner[province] = to.owner ?? s.owner[province] ?? 0;
  s.occupier[province] = to.occupier ?? s.occupier[province] ?? 0;
  if (holderOf(s, province) !== holder) [s.works[province], s.militiaLost[province]] = [null, 0];
  if (s.owner[province] !== owner) s.pledges[province] = null;
  if (s.owner[province] !== owner) s.history.changes.push({ turn: s.turn, province, owner: s.owner[province], how: to.how ?? 'taken' });
  if (holderOf(s, province) !== holder || s.owner[province] !== owner) s.assimilation[province] = null;
}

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

/** Gives all land and corps of a country to another one. `stabilityOf`: how content each province is with that, asked before it changes hands. Corps in the middle of a siege go on with it. The caller eliminates the country. */
export function handOver(s: GameState, from: number, to: number, how: OwnerChange['how'] = 'taken', stabilityOf: (province: number) => number = () => 100): { provinces: number[]; men: number } {
  const provinces = s.owner.flatMap((owner, province) => (owner === from + 1 ? [province] : []));
  for (const province of provinces) changeHands(s, province, { owner: to + 1, how, stability: stabilityOf(province), ...(s.occupier[province] === to + 1 ? { occupier: 0 } : {}) });
  s.occupier.forEach((holder, province) => {
    if (holder === from + 1) changeHands(s, province, { occupier: to + 1 });
  });
  const corps = s.corps.filter((one) => one.faction === from);
  for (const one of corps) {
    one.number = freeNumber(s, to);
    Object.assign(one, { faction: to, resting: false, cutOffTurns: 0 });
    if (!one.engaged) Object.assign(one, { order: null, cameFrom: null });
  }
  return { provinces, men: corps.reduce((sum, one) => sum + menOf(one), 0) };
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

/** How many men of a corps would go back to which province; the numbers add up to menOf(corps). */
export function homecoming(corps: Pick<Corps, 'units' | 'homes'>): Map<number, number> {
  const men = menOf(corps);
  const homes = Object.entries(corps.homes).map(([province, weight]) => ({ province: Number(province), weight })).filter(({ weight }) => weight > 0).sort((a, b) => a.province - b.province);
  const all = homes.reduce((sum, { weight }) => sum + weight, 0);
  const parts = homes.map(({ province, weight }) => {
    const exact = (men * weight) / all;
    return { province, whole: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  const left = men - parts.reduce((sum, { whole }) => sum + whole, 0);
  // Those closest to one more man get the men who are left over.
  const lucky = new Set([...parts].sort((a, b) => b.rest - a.rest || a.province - b.province).slice(0, left).map(({ province }) => province));
  return new Map(parts.map(({ province, whole }) => [province, whole + (lucky.has(province) ? 1 : 0)] as const).filter(([, count]) => count > 0));
}

/** The homes of men who come together, each group counting by the men it has now. */
export function joinedHomes(...groups: Pick<Corps, 'units' | 'homes'>[]): Record<number, number> {
  const homes: Record<number, number> = {};
  for (const group of groups) for (const [province, men] of homecoming(group)) homes[province] = (homes[province] ?? 0) + men;
  return homes;
}

/** A corps without orders, with the next id and number. It still has to be added with addCorps(). Its men come from where it stands, unless told otherwise. */
export function newCorps(s: GameState, faction: number, at: number, units: Unit[], engines = 0, homes: Corps['homes'] = { [at]: menOf({ units }) }): Corps {
  return { id: s.nextCorpsId++, faction, number: freeNumber(s, faction), at, cameFrom: null, units, order: null, engaged: false, resting: false, cutOffTurns: 0, wins: 0, engines, full: menOf({ units }), lost: 0, raised: menOf({ units }), homes };
}
