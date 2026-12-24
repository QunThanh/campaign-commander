import { culturesOf } from './cultures.ts';
import { Checker, type Json } from './packs/checker.ts';
import { DIFFICULTIES, type Bundle, type PackIssue } from './packs/types.ts';
import { pairKey, pairOf } from './relations.ts';
import { menOf, type Corps, type Effort, type Faction, type GameState, type Order, type Pact, type Stake, type Unit, type War } from './state.ts';

const FORMAT = 1;
const KINDS = ['major', 'chieftain'] as const;
const ORDERS = ['attack', 'move', 'bombard', 'defend', 'merge'] as const;
const EFFORTS = ['improve', 'provoke'] as const;
const OUTCOMES = ['won', 'lost'] as const;
const SHARES_PRECISION = 0.001;
const WHOLE = Number.MAX_SAFE_INTEGER;

/** `broken`: damaged, or not a saved game. `version`: from another version of the format. `packs`: made with other packs. */
export type SaveProblem = 'broken' | 'version' | 'packs';

const packsOf = ({ campaign: { map, rules, units, symbols } }: Bundle) => ({ map, rules, units, symbols });

// ---------- Writing ----------

/** Provinces and factions are written by id, so a game survives a new order of provinces in the map. */
export function toSave(bundle: Bundle, s: GameState): string {
  const province = (index: number): string => bundle.map.provinces[index]?.id ?? '';
  const faction = (index: number): string => s.factions[index]?.id ?? '';
  const power = (value: number | undefined): string | null => (value ? faction(value - 1) : null);
  const sides = (pair: [number, number]) => pair.map(faction);
  const pact = (one: Pact) => ({ sides: sides(one.sides), until: one.until });
  const stake = (one: Stake) => ({ ...one, capital: province(one.capital), land: Object.fromEntries(Object.entries(one.land).map(([index, points]) => [province(Number(index)), points])) });
  const order = (one: Order | null) => (one && 'to' in one ? { ...one, to: province(one.to) } : one);

  return JSON.stringify({
    format: FORMAT, campaign: bundle.manifest.id, packs: packsOf(bundle),
    turn: s.turn, random: s.random, difficulty: s.difficulty, player: faction(s.player), builtTurn: s.builtTurn, outcome: s.outcome,
    factions: s.factions.map((one) => ({ ...one, capital: province(one.capital) })),
    provinces: Object.fromEntries(bundle.map.provinces.map(({ id }, i) => [id, {
      owner: power(s.owner[i]), occupier: power(s.occupier[i]), buildings: s.buildings[i] ?? [], wall: s.wall[i] ?? 0,
      repairing: s.repairing[i] ?? false, garrison: s.garrison[i] ?? 0,
      people: s.people[i] ?? 0, cultures: s.cultures[i] ?? {},
    }])),
    corps: s.corps.map((one) => ({
      ...one, faction: faction(one.faction), at: province(one.at), cameFrom: one.cameFrom === null ? null : province(one.cameFrom), order: order(one.order),
    })),
    nextCorpsId: s.nextCorpsId,
    wars: s.wars.map((war) => ({ sides: sides(war.sides), since: war.since, stakes: war.stakes.map(stake) })),
    alliances: s.alliances.map(pact), truces: s.truces.map(pact), refusals: s.refusals.map(pact),
    opinions: Object.entries(s.opinions).map(([key, value]) => ({ sides: sides(pairOf(key)), value })),
    efforts: s.efforts.map((one) => ({ ...one, from: faction(one.from), to: faction(one.to) })),
    ceasefireOffers: s.ceasefireOffers.map(faction),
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
  private readonly buildings: Set<string>;
  private readonly classes: Set<string>;
  private readonly cultures: Set<string>;
  private readonly factions = new Map<string, number>();
  private readonly balance: Bundle['balance'];
  private readonly provinceCultures: Bundle['campaign']['provinceCultures'];

  constructor(bundle: Bundle, check: Checker, packs: Checker) {
    this.check = check;
    this.packs = packs;
    this.balance = bundle.balance;
    this.provinceCultures = bundle.campaign.provinceCultures;
    this.provinces = new Map(bundle.map.provinces.map(({ id }, i) => [id, i]));
    this.cultures = new Set(bundle.campaign.cultures.map(({ id }) => id));
    this.buildings = new Set(bundle.units.buildings.map(({ id }) => id));
    this.classes = new Set(bundle.units.classes.map(({ id }) => id));
  }

  private indexIn(ids: Map<string, number>, value: unknown, path: string, unknown: Checker): number {
    const id = this.check.text(value, path);
    const index = ids.get(id);
    if (index === undefined) unknown.error(path, 'unknown id');
    return index ?? 0;
  }

  private readonly province = (value: unknown, path: string): number => this.indexIn(this.provinces, value, path, this.packs);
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

  private readonly stake = (value: unknown, path: string): Stake => {
    const json = this.check.record(value, path);
    const land = Object.entries(this.check.dictionary(json.land, `${path}.land`, this.amount));
    return {
      land: Object.fromEntries(land.map(([id, points]) => [this.province(id, `${path}.land`), points])),
      capital: this.province(json.capital, `${path}.capital`), landPoints: this.amount(json.landPoints, `${path}.landPoints`),
      men: this.amount(json.men, `${path}.men`), killed: this.amount(json.killed, `${path}.killed`),
    };
  };

  private readonly war = (value: unknown, path: string): War => {
    const json = this.check.record(value, path);
    const [first, second, ...rest] = this.check.list(json.stakes, `${path}.stakes`, this.stake);
    if (!first || !second || rest.length > 0) this.check.error(`${path}.stakes`, 'not two stakes');
    const none: Stake = { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0 };
    return { sides: this.pair(json.sides, `${path}.sides`), since: this.count(json.since, `${path}.since`), stakes: [first ?? none, second ?? none] };
  };

  private order(value: unknown, path: string): Order | null {
    if (value === null) return null;
    const json = this.check.record(value, path);
    const type = this.check.oneOf(json.type, `${path}.type`, ORDERS);
    if (type === 'defend') return { type };
    if (type === 'merge') return { type, into: this.count(json.into, `${path}.into`) };
    return { type, to: this.province(json.to, `${path}.to`) };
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

  private readonly corps = (value: unknown, path: string): Corps => {
    const json = this.check.record(value, path);
    const listed = this.check.list(json.units, `${path}.units`, this.unit);
    if (listed.length === 0) this.check.error(`${path}.units`, 'empty');
    const given = this.order(json.order, `${path}.order`);
    const isFighting = this.flag(json.engaged, `${path}.engaged`);
    if (isFighting && given?.type !== 'attack') this.check.error(`${path}.engaged`, 'a siege without a target');
    const { units, engines } = json.engines === undefined ? this.withEngines(listed) : { units: listed, engines: this.count(json.engines, `${path}.engines`) };
    // Corps with engines could attack once.
    const isBarred = engines > 0 && given?.type === 'attack';
    const [order, engaged] = isBarred ? [null, false] : [given, isFighting];
    return {
      id: this.count(json.id, `${path}.id`), faction: this.faction(json.faction, `${path}.faction`), number: this.check.integer(json.number, `${path}.number`, 1, WHOLE),
      at: this.province(json.at, `${path}.at`), cameFrom: json.cameFrom === null ? null : this.province(json.cameFrom, `${path}.cameFrom`),
      units, order, engaged, resting: this.flag(json.resting, `${path}.resting`), cutOffTurns: this.count(json.cutOffTurns, `${path}.cutOffTurns`),
      // Games saved before there was experience do not have it.
      wins: json.wins === undefined ? 0 : this.amount(json.wins, `${path}.wins`),
      engines,
      // Nobody had lost anything when the game did not count it yet.
      full: json.full === undefined ? menOf({ units }) : this.count(json.full, `${path}.full`),
      lost: json.lost === undefined ? 0 : this.count(json.lost, `${path}.lost`),
    };
  };

  private readonly country = (value: unknown, path: string): Faction => {
    const json = this.check.record(value, path);
    return {
      id: this.check.id(json.id, `${path}.id`), name: this.check.text(json.name, `${path}.name`), color: this.check.color(json.color, `${path}.color`),
      kind: this.check.oneOf(json.kind, `${path}.kind`, KINDS), capital: this.province(json.capital, `${path}.capital`), alive: this.flag(json.alive, `${path}.alive`),
      // Campaigns without cultures leave it empty.
      culture: this.cultures.size === 0 && json.culture === '' ? '' : this.known(json.culture, this.cultures, `${path}.culture`),
    };
  };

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

  private land(value: unknown): Pick<GameState, 'owner' | 'occupier' | 'buildings' | 'wall' | 'repairing' | 'garrison' | 'people' | 'cultures'> {
    const json = this.check.record(value, 'provinces');
    for (const id of Object.keys(json)) this.province(id, 'provinces');
    const isNew = (id: string) => json[id] === undefined;
    for (const id of [...this.provinces.keys()].filter(isNew)) this.packs.error(`provinces.${id}`, 'not in the file');
    const rows = [...this.provinces.keys()].filter((id) => !isNew(id)).map((id) => {
      const path = `provinces.${id}`;
      const row = this.check.record(json[id], path);
      return {
        owner: this.power(row.owner, `${path}.owner`), occupier: this.power(row.occupier, `${path}.occupier`),
        buildings: this.check.list(row.buildings, `${path}.buildings`, (item, at) => this.known(item, this.buildings, at)),
        wall: this.amount(row.wall, `${path}.wall`), repairing: this.flag(row.repairing, `${path}.repairing`), garrison: this.count(row.garrison, `${path}.garrison`),
        people: this.count(row.people, `${path}.people`), cultures: this.shares(row.cultures, id),
      };
    });
    return {
      owner: rows.map((row) => row.owner), occupier: rows.map((row) => row.occupier), buildings: rows.map((row) => row.buildings),
      wall: rows.map((row) => row.wall), repairing: rows.map((row) => row.repairing), garrison: rows.map((row) => row.garrison),
      people: rows.map((row) => row.people), cultures: rows.map((row) => row.cultures),
    };
  }

  state(json: Json): GameState {
    const { check } = this;
    const factions = check.list(json.factions, 'factions', this.country);
    check.unique(factions, (one) => one.id, (i) => `factions[${i}].id`);
    factions.forEach((one, i) => this.factions.set(one.id, i));

    const corps = check.list(json.corps, 'corps', this.corps);
    check.unique(corps, (one) => one.id, (i) => `corps[${i}].id`);
    const highest = corps.reduce((most, one) => Math.max(most, one.id), 0);
    const asked = Object.entries(check.dictionary(json.allianceAsked, 'allianceAsked', this.count));
    return {
      turn: check.integer(json.turn, 'turn', 1, WHOLE), random: this.count(json.random, 'random'),
      difficulty: check.oneOf(json.difficulty, 'difficulty', DIFFICULTIES), player: this.faction(json.player, 'player'),
      factions, ...this.land(json.provinces), corps, nextCorpsId: check.integer(json.nextCorpsId, 'nextCorpsId', highest + 1, WHOLE),
      wars: check.list(json.wars, 'wars', this.war), alliances: check.list(json.alliances, 'alliances', this.pact),
      truces: check.list(json.truces, 'truces', this.pact), refusals: check.list(json.refusals, 'refusals', this.pact),
      opinions: Object.fromEntries(check.list(json.opinions, 'opinions', this.opinion)), efforts: check.list(json.efforts, 'efforts', this.effort),
      ceasefireOffers: check.list(json.ceasefireOffers, 'ceasefireOffers', this.faction),
      allianceAsked: Object.fromEntries(asked.map(([id, turn]) => [this.faction(id, 'allianceAsked'), turn])),
      builtTurn: this.count(json.builtTurn, 'builtTurn'),
      outcome: json.outcome === null ? null : check.oneOf(json.outcome, 'outcome', OUTCOMES),
    };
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
