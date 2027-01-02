import { culturesOf } from './cultures.ts';
import { alliesOf, friendly, headOf, truceBetween, warBetween } from './diplomacy.ts';
import { Checker, type Json } from './packs/checker.ts';
import { DIFFICULTIES, TAX_LEVELS, withNeeds, type Bundle, type PackIssue, type TaxLevel } from './packs/types.ts';
import { placeAt } from './places.ts';
import { pairKey, pairOf } from './relations.ts';
import { menOf, SCAR, type Alliance, type Annexation, type Assimilation, type Ballot, type Consent, type Corps, type Demand, type Effort, type Faction, type GameState, type Helper, type History, type Order, type OwnFlag, type Pact, type Parley, type PeaceOffer, type Pledge, type Refusal, type Stake, type Terms, type Unit, type War, type Work } from './state.ts';

const FORMAT = 1;
const KINDS = ['major', 'chieftain'] as const;
const ORDERS = ['attack', 'move', 'bombard', 'defend', 'merge'] as const;
const EFFORTS = ['improve', 'provoke'] as const;
const OUTCOMES = ['won', 'lost'] as const;
const PACT_KINDS = ['alliance', 'truce'] as const;
const WAYS = ['taken', 'joined'] as const;
const SHARES_PRECISION = 0.001;
const MOST_STABLE = 100;
const WHOLE = Number.MAX_SAFE_INTEGER;

/** `broken`: damaged, or not a saved game. `version`: from another version of the format. `packs`: made with other packs. */
export type SaveProblem = 'broken' | 'version' | 'packs';

const packsOf = ({ campaign: { map, rules, units, symbols } }: Bundle) => ({ map, rules, units, symbols });

// ---------- Writing ----------

/** Provinces and factions are written by id, so a game survives a new order of provinces in the map. */
export function toSave(bundle: Bundle, s: GameState): string {
  const province = (index: number): string => bundle.map.provinces[index]?.id ?? '';
  /** Where a corps may be: a province or a sea zone. */
  const place = (index: number): string => placeAt(bundle.map, index)?.id ?? '';
  const faction = (index: number): string => s.factions[index]?.id ?? '';
  const power = (value: number | undefined): string | null => (value ? faction(value - 1) : null);
  const sides = (pair: [number, number]) => pair.map(faction);
  const byProvince = (prices: Record<number, number>) => Object.fromEntries(Object.entries(prices).map(([index, price]) => [province(Number(index)), price]));
  const pact = (one: Pact) => ({ sides: sides(one.sides), until: one.until });
  const stake = (one: Stake) => ({ ...one, capital: province(one.capital), land: Object.fromEntries(Object.entries(one.land).map(([index, points]) => [province(Number(index)), points])), killedBy: Object.fromEntries(Object.entries(one.killedBy).map(([index, men]) => [faction(Number(index)), men])) });
  const order = (one: Order | null) => (one && 'to' in one ? { ...one, to: place(one.to) } : one);

  const termsOut = ({ take, give, money, helped }: Terms) => ({ take: take.map(province), give: give.map(province), money, ...(helped ? { helped: helped.map((one) => ({ ...one, faction: faction(one.faction) })) } : {}) });
  const demandOut = (demand: Demand) => ({ ...demand, provinces: demand.provinces.map(province), ...(demand.shares ? { shares: demand.shares.map((one) => ({ ...one, faction: faction(one.faction), provinces: one.provinces.map(province) })) } : {}) });
  return JSON.stringify({
    format: FORMAT, campaign: bundle.manifest.id, packs: packsOf(bundle),
    turn: s.turn, random: s.random, difficulty: s.difficulty, player: faction(s.player), outcome: s.outcome,
    factions: s.factions.map((one) => ({ ...one, capital: province(one.capital), lord: one.lord === null ? null : faction(one.lord) })),
    provinces: Object.fromEntries(bundle.map.provinces.map(({ id }, i) => [id, {
      owner: power(s.owner[i]), occupier: power(s.occupier[i]), buildings: s.buildings[i] ?? [], wall: s.wall[i] ?? 0,
      militiaLost: s.militiaLost[i] ?? 0, repairing: s.repairing[i] ?? false, work: s.works[i] ?? null, stability: s.stability[i] ?? MOST_STABLE, assimilation: s.assimilation[i] ?? null, scar: s.scars[i] ?? 0, garrison: s.garrison[i] ?? 0,
      people: s.people[i] ?? 0, peak: s.peak[i] ?? 0, cultures: s.cultures[i] ?? {}, pledge: s.pledges[i] ?? null,
    }])),
    corps: s.corps.map((one) => ({
      ...one, faction: faction(one.faction), at: place(one.at), cameFrom: one.cameFrom === null ? null : place(one.cameFrom), order: order(one.order),
      homes: Object.fromEntries(Object.entries(one.homes).map(([index, weight]) => [province(Number(index)), weight])),
    })),
    nextCorpsId: s.nextCorpsId,
    wars: s.wars.map((war) => ({ sides: sides(war.sides), since: war.since, stakes: war.stakes.map(stake), helpers: war.helpers.map((list) => list.map((one) => ({ ...one, faction: faction(one.faction) }))), quiet: war.quiet, ...(war.isUnjust ? { isUnjust: true } : {}), ...(war.isPunitive ? { isPunitive: true } : {}) })),
    alliances: s.alliances.map((one) => ({ ...pact(one), since: one.since })), truces: s.truces.map(pact), refusals: s.refusals.map((one) => ({ ...pact(one), ...(one.isRenewal ? { isRenewal: true } : {}), ...(one.isCall ? { isCall: true } : {}) })),
    opinions: Object.entries(s.opinions).map(([key, value]) => ({ sides: sides(pairOf(key)), value })),
    efforts: s.efforts.map((one) => ({ ...one, from: faction(one.from), to: faction(one.to) })),
    annexations: s.annexations.map((one) => ({ ...one, by: faction(one.by), of: faction(one.of), prices: byProvince(one.prices) })),
    consents: s.consents.map(({ by, of, prices }) => ({ by: faction(by), of: faction(of), ...(prices ? { prices: byProvince(prices) } : {}) })),
    ballots: s.ballots.map((one) => ({ ...one, by: faction(one.by), of: faction(one.of), open: one.open.map((vote) => ({ ...vote, province: province(vote.province) })) })),
    peaceOffers: s.peaceOffers.map(({ from, terms }) => ({ from: faction(from), terms: terms && termsOut(terms) })), calls: s.calls.map(({ from, on }) => ({ from: faction(from), on: faction(on) })), parleys: s.parleys.map((one) => ({ ...one, by: faction(one.by), on: faction(one.on), terms: one.terms && termsOut(one.terms), demand: one.demand && demandOut(one.demand) })), renewals: s.renewals.map((one) => ({ ...one, by: faction(one.by) })), boons: s.boons, story: s.story, autoRepair: s.autoRepair,
    history: {
      since: s.history.since, first: Object.fromEntries(s.history.first.map((owner, i) => [province(i), power(owner)])),
      changes: s.history.changes.map((one) => ({ ...one, province: province(one.province), owner: power(one.owner) })),
    },
    allianceAsked: Object.fromEntries(Object.entries(s.allianceAsked).map(([index, turn]) => [faction(Number(index)), turn])),
  });
}

// ---------- Reading ----------

/** Reads a file field by field; every fault becomes an issue, and one issue is enough to refuse the file. */
class Reader {
  private readonly check: Checker;
  /** For what the file and the packs disagree about, which is not the file's fault. */
  private readonly packs: Checker;
  private readonly provinces: Map<string, number>;
  /** Provinces and sea zones. */
  private readonly places: Map<string, number>;
  private readonly buildings: Set<string>;
  private readonly retired: Set<string>;
  private readonly classes: Set<string>;
  private readonly cultures: Set<string>;
  private readonly factions = new Map<string, number>();
  private readonly balance: Bundle['balance'];
  private readonly population: Bundle['campaign']['population'];
  private readonly provinceCultures: Bundle['campaign']['provinceCultures'];
  /** Province index, by faction. */
  private capitals: number[] = [];
  /** Saved before countries had money. */
  private isBeforeMoney = false;

  constructor(bundle: Bundle, check: Checker, packs: Checker) {
    this.check = check;
    this.packs = packs;
    this.balance = bundle.balance;
    this.population = bundle.campaign.population;
    this.provinceCultures = bundle.campaign.provinceCultures;
    this.provinces = new Map(bundle.map.provinces.map(({ id }, i) => [id, i]));
    this.places = new Map([...bundle.map.provinces, ...bundle.map.seas].map(({ id }, i) => [id, i]));
    this.cultures = new Set(bundle.campaign.cultures.map(({ id }) => id));
    this.buildings = new Set(bundle.units.buildings.map(({ id }) => id));
    this.retired = new Set(bundle.units.retired);
    this.classes = new Set(bundle.units.classes.map(({ id }) => id));
  }

  private indexIn(ids: Map<string, number>, value: unknown, path: string, unknown: Checker): number {
    const id = this.check.text(value, path);
    const index = ids.get(id);
    if (index === undefined) unknown.error(path, 'unknown id');
    return index ?? 0;
  }

  private readonly province = (value: unknown, path: string): number => this.indexIn(this.provinces, value, path, this.packs);
  private readonly place = (value: unknown, path: string): number => this.indexIn(this.places, value, path, this.packs);
  private readonly faction = (value: unknown, path: string): number => this.indexIn(this.factions, value, path, this.check);
  private readonly count = (value: unknown, path: string): number => this.check.integer(value, path, 0, WHOLE);
  private readonly amount = (value: unknown, path: string): number => this.check.amount(value, path);
  private readonly power = (value: unknown, path: string): number => (value === null ? 0 : this.faction(value, path) + 1);

  private flag(value: unknown, path: string): boolean {
    if (typeof value !== 'boolean') this.check.error(path, 'not true or false');
    return value === true;
  }

  private known(value: unknown, ids: Set<string>, path: string): string {
    const text = this.check.text(value, path);
    this.packs.known(text, ids, path, 'id');
    return text;
  }

  private readonly pair = (value: unknown, path: string): [number, number] => {
    const [a, b, ...rest] = this.check.list(value, path, this.faction);
    if (a === undefined || b === undefined || a === b || rest.length > 0) this.check.error(path, 'not two different factions');
    return [a ?? 0, b ?? 0];
  };

  private readonly pact = (value: unknown, path: string): Pact => {
    const json = this.check.record(value, path);
    return { sides: this.pair(json.sides, `${path}.sides`), until: this.count(json.until, `${path}.until`) };
  };

  private readonly refusal = (value: unknown, path: string): Refusal => {
    const pact = this.pact(value, path);
    const json = this.check.record(value, path);
    return { ...pact, ...(json.isRenewal === true ? { isRenewal: true } : {}), ...(json.isCall === true ? { isCall: true } : {}) };
  };

  private readonly alliance = (value: unknown, path: string): Alliance => {
    const pact = this.pact(value, path);
    const { since } = this.check.record(value, path);
    // It may have begun before the game did, in the eyes of older games.
    return { ...pact, since: since === undefined ? pact.until - this.balance.relations.allianceTurns : this.check.integer(since, `${path}.since`, -WHOLE, WHOLE) };
  };

  private readonly opinion = (value: unknown, path: string): [string, number] => {
    const json = this.check.record(value, path);
    const [a, b] = this.pair(json.sides, `${path}.sides`);
    return [pairKey(a, b), this.check.integer(json.value, `${path}.value`, -100, 100)];
  };

  private readonly effort = (value: unknown, path: string): Effort => {
    const json = this.check.record(value, path);
    const [from, to] = this.pair([json.from, json.to], path);
    return { from, to, kind: this.check.oneOf(json.kind, `${path}.kind`, EFFORTS), until: this.count(json.until, `${path}.until`) };
  };

  /** `owner` as in the state. In older games a country was bought as a whole: all its land shares what is left to pay. */
  private annexation(value: unknown, path: string, owner: number[]): Annexation {
    const json = this.check.record(value, path);
    const [by, of] = this.pair([json.by, json.of], path);
    const [left, perTurn] = [this.count(json.left, `${path}.left`), this.count(json.perTurn, `${path}.perTurn`)];
    if (json.prices !== undefined) {
      return { by, of, left, perTurn, prices: this.prices(json.prices, `${path}.prices`) };
    }
    const theirs = owner.flatMap((one, province) => (one === of + 1 ? [province] : []));
    return { by, of, left, perTurn, prices: Object.fromEntries(theirs.map((province) => [province, (left * perTurn) / theirs.length])) };
  }

  /** Buildings that people wish for; those that are gone are forgotten. */
  private wishes(value: unknown, path: string): string[] {
    return this.check.list(value, path, (item, at) => (typeof item === 'string' && this.retired.has(item) ? '' : this.known(item, this.buildings, at))).filter((id) => id !== '');
  }

  private readonly ballot = (value: unknown, path: string): Ballot => {
    const json = this.check.record(value, path);
    const [by, of] = this.pair([json.by, json.of], path);
    const open = this.check.list(json.open, `${path}.open`, (item, at) => {
      const vote = this.check.record(item, at);
      return { province: this.province(vote.province, `${at}.province`), percent: this.count(vote.percent, `${at}.percent`), price: this.amount(vote.price, `${at}.price`), wishes: this.wishes(vote.wishes, `${at}.wishes`) };
    });
    return { by, of, bought: this.count(json.bought, `${path}.bought`), open };
  };

  /** What a province was promised. Older games did not know promises. */
  private pledge(value: unknown, path: string): Pledge | null {
    if (value === undefined || value === null) return null;
    const json = this.check.record(value, path);
    return { wishes: this.wishes(json.wishes, `${path}.wishes`), left: this.check.integer(json.left, `${path}.left`, 1, WHOLE) };
  }

  private readonly peaceOffer = (value: unknown, path: string): PeaceOffer => {
    const json = this.check.record(value, path);
    const from = this.faction(json.from, `${path}.from`);
    return { from, terms: json.terms === null ? null : this.terms(json.terms, `${path}.terms`) };
  };

  private terms(value: unknown, path: string): Terms {
    const json = this.check.record(value, path);
    const land = (side: 'take' | 'give') => this.check.list(json[side], `${path}.${side}`, this.province);
    const helped = json.helped === undefined ? {} : { helped: this.check.list(json.helped, `${path}.helped`, (item, at) => {
      const one = this.check.record(item, at);
      return { faction: this.faction(one.faction, `${at}.faction`), money: this.count(one.money, `${at}.money`) };
    }) };
    return { take: land('take'), give: land('give'), money: this.check.integer(json.money, `${path}.money`, -WHOLE, WHOLE), ...helped };
  }

  private demand(value: unknown, path: string): Demand {
    const json = this.check.record(value, path);
    const goods = (one: Json, at: string) => ({ provinces: this.check.list(one.provinces, `${at}.provinces`, this.province), money: this.count(one.money, `${at}.money`) });
    const shares = json.shares === undefined ? {} : { shares: this.check.list(json.shares, `${path}.shares`, (item, at) => {
      const one = this.check.record(item, at);
      return { faction: this.faction(one.faction, `${at}.faction`), ...goods(one, at), ...(one.men === undefined ? {} : { men: this.count(one.men, `${at}.men`) }) };
    }) };
    return { ...goods(json, path), men: this.count(json.men, `${path}.men`), ...(json.vassal === true ? { vassal: true } : {}), ...shares };
  }

  private readonly parley = (value: unknown, path: string): Parley => {
    const json = this.check.record(value, path);
    const kind = this.check.oneOf(json.kind, `${path}.kind`, ['white', 'terms', 'demand'] as const);
    if ((kind === 'terms') !== (json.terms !== null) || (kind === 'demand') !== (json.demand !== null)) this.check.error(path, 'does not fit its kind');
    return {
      by: this.faction(json.by, `${path}.by`), on: this.faction(json.on, `${path}.on`), kind, isAnswer: this.flag(json.isAnswer, `${path}.isAnswer`),
      terms: json.terms === null ? null : this.terms(json.terms, `${path}.terms`), demand: json.demand === null ? null : this.demand(json.demand, `${path}.demand`),
    };
  };

  private readonly prices = (value: unknown, path: string): Record<number, number> =>
    Object.fromEntries(Object.entries(this.check.dictionary(value, path, this.amount)).map(([id, price]) => [this.province(id, path), price]));

  private readonly consent = (value: unknown, path: string): Consent => {
    const json = this.check.record(value, path);
    const [by, of] = this.pair([json.by, json.of], path);
    return json.prices === undefined ? { by, of } : { by, of, prices: this.prices(json.prices, `${path}.prices`) };
  };

  private readonly stake = (value: unknown, path: string): Stake => {
    const json = this.check.record(value, path);
    const land = Object.entries(this.check.dictionary(json.land, `${path}.land`, this.amount));
    return {
      land: Object.fromEntries(land.map(([id, points]) => [this.province(id, `${path}.land`), points])),
      capital: this.province(json.capital, `${path}.capital`), landPoints: this.amount(json.landPoints, `${path}.landPoints`),
      men: this.amount(json.men, `${path}.men`), killed: this.amount(json.killed, `${path}.killed`),
      // In older games everything counted for the main country.
      killedBy: json.killedBy === undefined ? {} : Object.fromEntries(Object.entries(this.check.dictionary(json.killedBy, `${path}.killedBy`, this.amount)).map(([id, men]) => [this.faction(id, `${path}.killedBy`), men])),
    };
  };

  private readonly helper = (value: unknown, path: string): Helper => {
    const json = this.check.record(value, path);
    return { faction: this.faction(json.faction, `${path}.faction`), men: this.count(json.men, `${path}.men`), lost: this.count(json.lost, `${path}.lost`), against: this.count(json.against, `${path}.against`) };
  };

  /** The two entries of something every side of a war has. */
  private both<T>(value: unknown, path: string, read: (value: unknown, path: string) => T, none: T): [T, T] {
    const [first, second, ...rest] = this.check.list(value, path, read);
    if (first === undefined || second === undefined || rest.length > 0) this.check.error(path, 'not one for each side');
    return [first ?? none, second ?? none];
  }

  private readonly war = (value: unknown, path: string): War => {
    const json = this.check.record(value, path);
    const none: Stake = { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0, killedBy: {} };
    return {
      sides: this.pair(json.sides, `${path}.sides`), since: this.count(json.since, `${path}.since`), stakes: this.both(json.stakes, `${path}.stakes`, this.stake, none),
      // Older games are read by oldHelpers(), when everything else is known.
      helpers: json.helpers === undefined ? [[], []] : this.both<Helper[]>(json.helpers, `${path}.helpers`, (list, at) => this.check.list(list, at, this.helper), []),
      quiet: json.quiet === undefined ? [0, 0] : this.both(json.quiet, `${path}.quiet`, this.count, 0),
      ...(json.isUnjust === true ? { isUnjust: true } : {}), ...(json.isPunitive === true ? { isPunitive: true } : {}),
    };
  };

  /** Once every ally of a country fought in its wars, so those who did when the game was saved go on with it, unless they have a war of their own with the same enemy. */
  private oldHelpers(s: GameState, rows: unknown): void {
    const list = Array.isArray(rows) ? (rows as (Json | null)[]) : [];
    const menOfAll = (faction: number) => s.corps.reduce((sum, corps) => (corps.faction === faction ? sum + menOf(corps) : sum), 0);
    s.wars.forEach((war, i) => {
      if (list[i]?.helpers !== undefined) return;
      war.helpers = ([0, 1] as const).map((side) => {
        const enemy = war.sides[side === 0 ? 1 : 0];
        const [ours, theirs] = [headOf(s, war.sides[side]), headOf(s, enemy)];
        return alliesOf(s, ours).filter((ally) => !friendly(s, ally, theirs) && !truceBetween(s, ally, theirs) && !warBetween(s, ally, enemy) && !warBetween(s, ally, theirs)).map((ally): Helper => ({ faction: ally, men: menOfAll(ally), lost: 0, against: 0 }));
      }) as War['helpers'];
    });
  }

  private order(value: unknown, path: string): Order | null {
    if (value === null) return null;
    const json = this.check.record(value, path);
    const type = this.check.oneOf(json.type, `${path}.type`, ORDERS);
    if (type === 'defend') return { type };
    if (type === 'merge') return { type, into: this.count(json.into, `${path}.into`) };
    const to = this.place(json.to, `${path}.to`);
    // Only provinces can be fought for.
    if (type !== 'move' && to >= this.provinces.size) this.check.error(`${path}.to`, 'not a province');
    if (type === 'bombard' && json.waits !== undefined && this.flag(json.waits, `${path}.waits`)) return { type, to, waits: true };
    return { type, to };
  }

  private readonly unit = (value: unknown, path: string): Unit => {
    const json = this.check.record(value, path);
    return { class: this.known(json.class, this.classes, `${path}.class`), lag: this.count(json.lag, `${path}.lag`), men: this.count(json.men, `${path}.men`) };
  };

  /** Siege engines used to be a kind of soldier. In games saved then, those men become the infantry that works them. */
  private withEngines(units: Unit[]): { units: Unit[]; engines: number } {
    const { siegeClass, levyClass, combat: { menPerEngine } } = this.balance;
    const crew = units.reduce((sum, unit) => (unit.class === siegeClass ? sum + unit.men : sum), 0);
    if (crew === 0 || siegeClass === levyClass) return { units, engines: 0 };
    const others = units.filter((unit) => unit.class !== siegeClass);
    const levies = others.find((unit) => unit.class === levyClass && unit.lag === 0);
    const joined = levies ? others.map((unit) => (unit === levies ? { ...unit, men: unit.men + crew } : unit)) : [...others, { class: levyClass, lag: 0, men: crew }];
    return { units: joined, engines: Math.floor(crew / menPerEngine) };
  }

  /** Where the men of a corps come from. In games that did not remember it, that is the capital. */
  private homes(value: unknown, faction: number, path: string): Record<number, number> {
    if (value === undefined) return { [this.capitals[faction] ?? 0]: 1 };
    const homes = Object.entries(this.check.dictionary(value, path, this.amount));
    if (homes.some(([, weight]) => weight > Number.MAX_SAFE_INTEGER)) this.check.error(path, 'more men than can be counted');
    if (!homes.some(([, weight]) => weight > 0)) this.check.error(path, 'men without a home');
    return Object.fromEntries(homes.map(([id, weight]) => [this.province(id, path), weight]));
  }

  private readonly corps = (value: unknown, path: string): Corps => {
    const json = this.check.record(value, path);
    const listed = this.check.list(json.units, `${path}.units`, this.unit);
    if (listed.length === 0) this.check.error(`${path}.units`, 'empty');
    const given = this.order(json.order, `${path}.order`);
    const isFighting = this.flag(json.engaged, `${path}.engaged`);
    if (isFighting && given?.type !== 'attack') this.check.error(`${path}.engaged`, 'a siege without a target');
    const { units, engines } = json.engines === undefined ? this.withEngines(listed) : { units: listed, engines: this.count(json.engines, `${path}.engines`) };
    // Corps with engines could attack once.
    const faction = this.faction(json.faction, `${path}.faction`);
    const isBarred = engines > 0 && given?.type === 'attack';
    const [order, engaged] = isBarred ? [null, false] : [given, isFighting];
    // Nobody had lost anything when the game did not count it yet.
    const full = json.full === undefined ? menOf({ units }) : this.count(json.full, `${path}.full`);
    return {
      id: this.count(json.id, `${path}.id`), faction, number: this.check.integer(json.number, `${path}.number`, 1, WHOLE),
      at: this.place(json.at, `${path}.at`), cameFrom: json.cameFrom === null ? null : this.place(json.cameFrom, `${path}.cameFrom`),
      units, order, engaged, resting: this.flag(json.resting, `${path}.resting`), cutOffTurns: this.count(json.cutOffTurns, `${path}.cutOffTurns`),
      // Games saved before there was experience do not have it.
      wins: json.wins === undefined ? 0 : this.amount(json.wins, `${path}.wins`),
      engines, full,
      lost: json.lost === undefined ? 0 : this.count(json.lost, `${path}.lost`),
      raised: json.raised === undefined ? Math.max(full, menOf({ units })) : this.count(json.raised, `${path}.raised`),
      homes: this.homes(json.homes, faction, `${path}.homes`),
    };
  };

  /** Games saved before a level had to be kept are free to choose another one. */
  private taxed(value: unknown, level: TaxLevel, path: string): Faction['taxed'] {
    if (value === undefined) return { level, turns: this.balance.economy.taxTurns };
    const json = this.check.record(value, path);
    return { level: this.check.oneOf(json.level, `${path}.level`, TAX_LEVELS), turns: this.count(json.turns, `${path}.turns`) };
  }

  private readonly ownFlag = (value: unknown, path: string): OwnFlag => {
    const json = this.check.record(value, path);
    return {
      design: this.check.text(json.design, `${path}.design`), emblem: json.emblem === null ? null : this.check.text(json.emblem, `${path}.emblem`),
      second: this.check.color(json.second, `${path}.second`), ink: this.check.color(json.ink, `${path}.ink`),
    };
  };

  private readonly country = (value: unknown, path: string): Faction => {
    const json = this.check.record(value, path);
    const kind = this.check.oneOf(json.kind, `${path}.kind`, KINDS);
    const taxLevel = json.taxLevel === undefined ? 'normal' : this.check.oneOf(json.taxLevel, `${path}.taxLevel`, TAX_LEVELS);
    return {
      id: this.check.id(json.id, `${path}.id`), name: this.check.text(json.name, `${path}.name`), color: this.check.color(json.color, `${path}.color`),
      kind, capital: this.province(json.capital, `${path}.capital`), alive: this.flag(json.alive, `${path}.alive`),
      // Campaigns without cultures leave it empty.
      culture: this.cultures.size === 0 && json.culture === '' ? '' : this.known(json.culture, this.cultures, `${path}.culture`),
      money: this.isBeforeMoney ? (kind === 'major' ? this.balance.economy.startMoney : 0) : this.check.integer(json.money, `${path}.money`, -WHOLE, WHOLE),
      taxLevel, taxed: this.taxed(json.taxed, taxLevel, `${path}.taxed`),
      isRebel: json.isRebel === undefined ? false : this.flag(json.isRebel, `${path}.isRebel`),
      // Who obeys whom is read by lords(), when all countries are known.
      lord: null, sworn: json.sworn === undefined ? 0 : this.count(json.sworn, `${path}.sworn`), restless: json.restless === undefined ? 0 : this.count(json.restless, `${path}.restless`),
      // Nobody could owe anything in older games.
      debt: json.debt === undefined ? 0 : this.count(json.debt, `${path}.debt`),
      isSinking: json.isSinking === undefined ? false : this.flag(json.isSinking, `${path}.isSinking`),
      tickets: json.tickets === undefined ? this.balance.tickets.start : this.count(json.tickets, `${path}.tickets`),
      tyranny: this.percent(json.tyranny, `${path}.tyranny`),
      ...(json.king === undefined ? {} : { king: this.check.text(json.king, `${path}.king`) }), ...(json.flag === undefined ? {} : { flag: this.ownFlag(json.flag, `${path}.flag`) }),
    };
  };

  /** Sets whom each country obeys. Nobody obeyed anybody in older games. */
  private lords(factions: Faction[], rows: unknown): void {
    const list = Array.isArray(rows) ? (rows as (Json | null)[]) : [];
    factions.forEach((one, i) => {
      const lord = list[i]?.lord ?? null;
      if (lord !== null) one.lord = this.faction(lord, `factions[${i}].lord`);
    });
    factions.forEach(({ lord }, i) => {
      if (lord !== null && (lord === i || factions[lord]?.lord !== null)) this.check.error(`factions[${i}].lord`, 'not a lord');
    });
  }

  /** What share of a province belongs to which culture. Games saved before cultures were mixed have what the campaign says. */
  private shares(value: unknown, province: string): Record<string, number> {
    if (value === undefined) return culturesOf(this.provinceCultures[province]);
    const path = `provinces.${province}.cultures`;
    const shares = this.check.dictionary(value, path, this.amount);
    for (const culture of Object.keys(shares)) this.known(culture, this.cultures, path);
    const sum = Object.values(shares).reduce((all, share) => all + share, 0);
    if (Math.abs(sum - (this.cultures.size === 0 ? 0 : 1)) > SHARES_PRECISION) this.check.error(path, 'shares that do not add up');
    return shares;
  }

  /** Buildings that are gone are left out. Walls used to be part of what they now need, so games saved then get them on top. */
  private standing(value: unknown, path: string): string[] {
    const list = this.check.list(value, path, (item, at) => (typeof item === 'string' && this.retired.has(item) ? '' : this.known(item, this.buildings, at))).filter((id) => id !== '');
    const { wall } = this.balance.buildings;
    const needed = withNeeds(this.balance, wall).filter((id) => id !== wall);
    const hadWall = this.isBeforeMoney && needed.length > 0 && !list.includes(wall) && needed.every((id) => list.includes(id));
    return hadWall ? [...list, wall] : list;
  }

  /** What is being built. In games saved when buildings stood at once that is nothing. */
  private work(value: unknown, path: string): Work | null {
    if (value === undefined || value === null) return null;
    const json = this.check.record(value, path);
    if (typeof json.building === 'string' && this.retired.has(json.building)) return null;
    const turns = this.check.integer(json.turns, `${path}.turns`, 1, WHOLE);
    return { building: this.known(json.building, this.buildings, `${path}.building`), turns, left: this.check.integer(json.left, `${path}.left`, 1, turns), paid: this.count(json.paid, `${path}.paid`) };
  }

  /** Everybody was content in games that did not know riots. */
  private calm(value: unknown, path: string): number {
    if (value === undefined) return MOST_STABLE;
    const stability = this.amount(value, path);
    if (stability > MOST_STABLE) this.check.error(path, 'more than content');
    return stability;
  }

  /** How resented a country is. Nobody was in older games. */
  private percent(value: unknown, path: string): number {
    if (value === undefined) return 0;
    const found = this.amount(value, path);
    if (found > 100) this.check.error(path, 'more than everything');
    return found;
  }

  /** What the war has done to a province. Older games did not remember it: nothing. */
  private scar(value: unknown, path: string): number {
    return value === undefined ? SCAR.none : this.check.integer(value, path, SCAR.none, SCAR.stormed);
  }

  /** The change of culture a province is going through. Older games did not know it. */
  private change(value: unknown, path: string): Assimilation | null {
    if (value === undefined || value === null) return null;
    const json = this.check.record(value, path);
    const from = this.check.dictionary(json.from, `${path}.from`, this.amount);
    for (const culture of Object.keys(from)) this.known(culture, this.cultures, `${path}.from`);
    return { left: this.check.integer(json.left, `${path}.left`, 1, WHOLE), from };
  }

  /** The people of a province now and the most it has had. Games that did not count it yet take the first day for it. */
  private peopleOf(row: Json, province: string): { people: number; peak: number } {
    const path = `provinces.${province}`;
    const people = this.count(row.people, `${path}.people`);
    if (row.peak === undefined) return { people, peak: Math.max(people, this.population[province] ?? 0) };
    const peak = this.count(row.peak, `${path}.peak`);
    if (peak < people) this.check.error(`${path}.peak`, 'less than the people there are');
    return { people, peak };
  }

  /** The share of the militia that is missing. In games saved before engines could hurt it nobody is. */
  private missing(value: unknown, path: string): number {
    if (value === undefined) return 0;
    const share = this.amount(value, path);
    if (share > 1) this.check.error(path, 'more than all of them');
    return share;
  }

  private land(value: unknown): Pick<GameState, 'owner' | 'occupier' | 'buildings' | 'wall' | 'militiaLost' | 'repairing' | 'works' | 'stability' | 'assimilation' | 'scars' | 'garrison' | 'people' | 'peak' | 'cultures' | 'pledges'> {
    const json = this.check.record(value, 'provinces');
    for (const id of Object.keys(json)) this.province(id, 'provinces');
    const isNew = (id: string) => json[id] === undefined;
    for (const id of [...this.provinces.keys()].filter(isNew)) this.packs.error(`provinces.${id}`, 'not in the file');
    const rows = [...this.provinces.keys()].filter((id) => !isNew(id)).map((id) => {
      const path = `provinces.${id}`;
      const row = this.check.record(json[id], path);
      return {
        owner: this.power(row.owner, `${path}.owner`), occupier: this.power(row.occupier, `${path}.occupier`),
        buildings: this.standing(row.buildings, `${path}.buildings`),
        wall: this.amount(row.wall, `${path}.wall`), militiaLost: this.missing(row.militiaLost, `${path}.militiaLost`), repairing: this.flag(row.repairing, `${path}.repairing`), work: this.work(row.work, `${path}.work`), stability: this.calm(row.stability, `${path}.stability`), assimilation: this.change(row.assimilation, `${path}.assimilation`), scar: this.scar(row.scar, `${path}.scar`), garrison: this.count(row.garrison, `${path}.garrison`),
        ...this.peopleOf(row, id), cultures: this.shares(row.cultures, id), pledge: this.pledge(row.pledge, `${path}.pledge`),
      };
    });
    return {
      owner: rows.map((row) => row.owner), occupier: rows.map((row) => row.occupier), buildings: rows.map((row) => row.buildings),
      wall: rows.map((row) => row.wall), militiaLost: rows.map((row) => row.militiaLost), repairing: rows.map((row) => row.repairing), works: rows.map((row) => row.work), stability: rows.map((row) => row.stability), assimilation: rows.map((row) => row.assimilation), scars: rows.map((row) => row.scar), garrison: rows.map((row) => row.garrison),
      people: rows.map((row) => row.people), peak: rows.map((row) => row.peak), cultures: rows.map((row) => row.cultures), pledges: rows.map((row) => row.pledge),
    };
  }

  /** Who owned what before. In games that did not remember it, that begins now. */
  private history(value: unknown, turn: number, owner: number[]): History {
    const { check } = this;
    if (value === undefined) return { since: turn, first: [...owner], changes: [] };
    const json = check.record(value, 'history');
    const since = check.integer(json.since, 'history.since', 1, turn);
    const first = check.record(json.first, 'history.first');
    return {
      since, first: [...this.provinces.keys()].map((id) => this.power(first[id], `history.first.${id}`)),
      changes: check.list(json.changes, 'history.changes', (item, path) => {
        const change = check.record(item, path);
        return {
          turn: check.integer(change.turn, `${path}.turn`, since, turn), province: this.province(change.province, `${path}.province`),
          owner: this.power(change.owner, `${path}.owner`), how: check.oneOf(change.how, `${path}.how`, WAYS),
        };
      }),
    };
  }

  state(json: Json): GameState {
    const { check } = this;
    const [firstFaction] = Array.isArray(json.factions) ? (json.factions as (Json | null)[]) : [];
    this.isBeforeMoney = firstFaction?.money === undefined;
    const factions = check.list(json.factions, 'factions', this.country);
    check.unique(factions, (one) => one.id, (i) => `factions[${i}].id`);
    factions.forEach((one, i) => this.factions.set(one.id, i));
    this.lords(factions, json.factions);
    this.capitals = factions.map(({ capital }) => capital);
    const player = this.faction(json.player, 'player');

    const corps = check.list(json.corps, 'corps', this.corps);
    check.unique(corps, (one) => one.id, (i) => `corps[${i}].id`);
    const highest = corps.reduce((most, one) => Math.max(most, one.id), 0);
    const asked = Object.entries(check.dictionary(json.allianceAsked, 'allianceAsked', this.count));
    const [turn, land] = [check.integer(json.turn, 'turn', 1, WHOLE), this.land(json.provinces)];
    const annexations = json.annexations === undefined ? [] : check.list(json.annexations, 'annexations', (item, path) => this.annexation(item, path, land.owner));
    const state: GameState = {
      turn, random: this.count(json.random, 'random'),
      difficulty: check.oneOf(json.difficulty, 'difficulty', DIFFICULTIES), player,
      factions, ...land, corps, nextCorpsId: check.integer(json.nextCorpsId, 'nextCorpsId', highest + 1, WHOLE),
      ballots: json.ballots === undefined ? [] : check.list(json.ballots, 'ballots', this.ballot),
      wars: check.list(json.wars, 'wars', this.war), alliances: check.list(json.alliances, 'alliances', this.alliance),
      truces: check.list(json.truces, 'truces', this.pact), refusals: check.list(json.refusals, 'refusals', this.refusal),
      opinions: Object.fromEntries(check.list(json.opinions, 'opinions', this.opinion)), efforts: check.list(json.efforts, 'efforts', this.effort),
      annexations,
      // Whoever was being bought before had not been asked, and is not asked afterwards.
      consents: json.consents === undefined ? annexations.map(({ by, of }) => ({ by, of })) : check.list(json.consents, 'consents', this.consent),
      // Before there were terms, only a white peace could be offered.
      peaceOffers: json.peaceOffers === undefined ? check.list(json.ceasefireOffers, 'ceasefireOffers', this.faction).map((from) => ({ from, terms: null })) : check.list(json.peaceOffers, 'peaceOffers', this.peaceOffer),
      calls: json.calls === undefined ? [] : check.list(json.calls, 'calls', (item, path) => {
        const one = check.record(item, path);
        return { from: this.faction(one.from, `${path}.from`), on: this.faction(one.on, `${path}.on`) };
      }),
      parleys: json.parleys === undefined ? [] : check.list(json.parleys, 'parleys', this.parley),
      renewals: json.renewals === undefined ? [] : check.list(json.renewals, 'renewals', (item, path) => {
        const one = check.record(item, path);
        return { by: this.faction(one.by, `${path}.by`), kind: check.oneOf(one.kind, `${path}.kind`, PACT_KINDS) };
      }),
      allianceAsked: Object.fromEntries(asked.map(([id, turn]) => [this.faction(id, 'allianceAsked'), turn])),
      autoRepair: json.autoRepair === undefined ? false : this.flag(json.autoRepair, 'autoRepair'),
      outcome: json.outcome === null ? null : check.oneOf(json.outcome, 'outcome', OUTCOMES),
      // Older games have none, and one that is gone from the balance is forgotten.
      boons: json.boons === undefined ? [] : check.list(json.boons, 'boons', (id, path) => check.text(id, path)).filter((id) => Object.hasOwn(this.balance.boons, id)),
      history: this.history(json.history, turn, land.owner),
      // Kept even when the stories are gone: the pack may come back.
      story: json.story === undefined ? [] : check.list(json.story, 'story', (item, path) => {
        const choice = check.record(item, path);
        return { story: check.text(choice.story, `${path}.story`), option: check.text(choice.option, `${path}.option`) };
      }),
    };
    this.oldHelpers(state, json.wars);
    return state;
  }
}

export function fromSave(bundle: Bundle, text: string): { state: GameState | null; problem: SaveProblem | null } {
  const refuse = (problem: SaveProblem) => ({ state: null, problem });
  const issues: PackIssue[] = [];
  const check = new Checker('', '', issues);
  const json = check.parse(text);
  if (!json || typeof json.format !== 'number') return refuse('broken');
  if (json.format !== FORMAT) return refuse('version');

  const campaign = check.text(json.campaign, 'campaign');
  const saved = check.record(json.packs, 'packs');
  const packs = Object.entries(packsOf(bundle)).map(([type, id]) => ({ id, saved: check.text(saved[type], `packs.${type}`) }));
  if (issues.length > 0) return refuse('broken');
  if (campaign !== bundle.manifest.id || packs.some((pack) => pack.id !== pack.saved)) return refuse('packs');

  const changes: PackIssue[] = [];
  const state = new Reader(bundle, check, new Checker('', '', changes)).state(json);
  if (issues.length > 0) return refuse('broken');
  return changes.length > 0 ? refuse('packs') : { state, problem: null };
}
