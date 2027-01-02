import { buildGraph } from '../../src/core/graph.ts';
import type { Balance, BoonKind, Bundle, MapPack, Terrain } from '../../src/core/packs/types.ts';
import { resolveRules, type Rules, type World } from '../../src/core/rules.ts';
import type { Corps, Faction, GameState, Stake, War } from '../../src/core/state.ts';
import { ruleModules } from '../../src/ruleModules.ts';
import { tinyBalance } from './tinyBalance.ts';

const CLASSES = { foot: 1, levy: 1, horse: 2, siege: 1 };
const PLAIN = { money: 0, coast: false };
const CONSTRUCTION: Balance['construction'] = {
  city: { price: 2000, turns: 4, needs: null, tax: 0.2, growth: 0.0025, ...PLAIN }, wall: { price: 1000, turns: 3, needs: 'city', tax: 0, growth: 0, ...PLAIN },
  market: { price: 1200, turns: 2, needs: null, tax: 0.3, growth: 0, ...PLAIN }, farm: { price: 800, turns: 2, needs: null, tax: 0, growth: 0.005, ...PLAIN },
  barracks: { price: 800, turns: 2, needs: null, tax: 0, growth: 0, ...PLAIN }, stable: { price: 1000, turns: 2, needs: null, tax: 0, growth: 0, ...PLAIN }, forge: { price: 1200, turns: 2, needs: null, tax: 0, growth: 0, ...PLAIN },
  moat: { price: 500, turns: 2, needs: null, tax: 0, growth: 0, ...PLAIN }, tower: { price: 300, turns: 1, needs: null, tax: 0, growth: 0, ...PLAIN }, medic: { price: 600, turns: 1, needs: null, tax: 0, growth: 0, ...PLAIN },
  school: { price: 1000, turns: 2, needs: null, tax: 0, growth: 0.002, ...PLAIN },
  port: { price: 1500, turns: 3, needs: null, tax: 0, growth: 0, money: 100, coast: true },
};
const BUILDINGS = Object.keys(CONSTRUCTION);
const BOONS: Balance['boons'] = Object.fromEntries(Object.entries<{ kind: BoonKind; value: number; buildings?: string[] }>({
  treasury: { kind: 'money', value: 800 },
  taxes: { kind: 'tax', value: 0.04 },
  wages: { kind: 'wage', value: 0.04 },
  recruits: { kind: 'raise', value: 0.1 },
  port: { kind: 'build', value: 0.4, buildings: ['port'] },
  camp: { kind: 'build', value: 0.4, buildings: ['barracks'] },
  farm: { kind: 'build', value: 0.4, buildings: ['farm'] },
  stable: { kind: 'build', value: 0.4, buildings: ['stable'] },
  forge: { kind: 'build', value: 0.4, buildings: ['forge'] },
  market: { kind: 'build', value: 0.25, buildings: ['market'] },
  citadel: { kind: 'build', value: 0.15, buildings: ['city', 'wall'] },
  attack: { kind: 'attack', value: 0.03 },
  defence: { kind: 'defence', value: 0.04 },
  riders: { kind: 'cavalry', value: 0.1 },
  siege: { kind: 'siege', value: 0.25 },
  joint: { kind: 'joint', value: 0.05 },
  guard: { kind: 'guard', value: 500 },
  veterans: { kind: 'veteran', value: 2 },
  healing: { kind: 'recovery', value: 0.25 },
  stores: { kind: 'hunger', value: 0.3 },
  friends: { kind: 'opinion', value: 10 },
  pacts: { kind: 'pact', value: 0.1 },
  buying: { kind: 'annex', value: 0.1 },
  calm: { kind: 'stability', value: 1 },
  births: { kind: 'growth', value: 0.15 },
}).map(([id, boon]) => [id, { buildings: [], ...boon }]));

export const testBalance = (): Balance => ({
  ...structuredClone(tinyBalance),
  marchSpeed: CLASSES,
  attack: { foot: 1, levy: 0.7, horse: 1.35, siege: 0 },
  defence: { foot: 1.1, levy: 0.9, horse: 0.9, siege: 0 },
  buildings: { citadel: 'city', wall: 'wall', moat: 'moat', barracks: 'barracks', stable: 'stable', forge: 'forge', tower: 'tower', medic: 'medic', port: 'port', farm: 'farm' },
  regularClass: 'foot', levyClass: 'levy', cavalryClass: 'horse', siegeClass: 'siege',
  jointAttackBonus: [0, 0, 0.05, 0.15, 0.25, 0.35],
  start: { ...structuredClone(tinyBalance.start), mixes: [[{ class: 'foot', lag: 0, share: 1 }]] },
  construction: structuredClone(CONSTRUCTION),
  economy: { ...tinyBalance.economy, wages: { foot: 35, levy: 25, horse: 60, siege: 0 }, prices: { foot: 150, levy: 150, horse: 300, siege: 0 } },
  boons: structuredClone(BOONS),
  founding: { extra: 2, people: 30_000, buildings: ['city', 'wall', 'barracks', 'market'] },
  buildable: ['tower'],
  buildableOccupied: ['tower'],
});

export const shippedRules = (): Rules => {
  const { rules } = resolveRules(['rules/co-ban'], ruleModules);
  if (!rules) throw new Error('the shipped rules are incomplete');
  return rules;
};

/** A computer that does nothing, so tests about the turn see only the orders they give. */
const IDLE: Rules['ai'] = { orders: () => {}, joinPlayer: () => {}, diplomacy: () => [], shares: () => [], claims: () => ({ provinces: [], men: 0, money: 0 }), answerVotes: () => [], recruit: () => {}, build: () => {}, govern: () => {}, savings: () => Infinity, repairBudget: (_w, s) => s.factions.map(({ money }) => money) };

export interface Setup {
  /** "a-b b-c": provinces are created in order of appearance, 10 km apart on a line. */
  links: string;
  /** Sea zones: "bay gulf", and what they touch: "port-bay bay-gulf". p('bay') gives the place of a zone. */
  seas?: string;
  seaLinks?: string;
  /** Faction id -> its provinces, the capital first, or '' for none. The first faction is the player. */
  factions: Record<string, string>;
  chieftains?: string[];
  buildings?: Record<string, string[]>;
  /** People by province; 10,000 where nothing is given. */
  people?: Record<string, number>;
  /** Kind of land by province; plain where nothing is given. */
  terrain?: Record<string, Terrain>;
  /** Shares of the cultures "one" and "other" by province; all "one" where nothing is given. Every country is "one". */
  cultures?: Record<string, Record<string, number>>;
  /** Money of the lords; more than they can spend where nothing is given. */
  money?: Record<string, number>;
  /** Diplomacy tickets; more than anybody can spend where nothing is given. */
  tickets?: Record<string, number>;
  wars?: string[];
  alliances?: string[];
  /** "me-foe:ally": the ally helps `me` in the war between `me` and `foe`. */
  helpers?: string[];
  /** "lord-vassal" */
  vassals?: string[];
  /** Countries are resented and punished for conquests; without it the rules are as if there was no such thing. */
  tyrants?: boolean;
  /** Use the shipped computer player instead of an idle one. */
  thinking?: boolean;
}

export interface TestGame {
  w: World;
  s: GameState;
  /** Province index by id. */
  p: (id: string) => number;
  /** Faction index by id. */
  f: (id: string) => number;
  /** Adds a corps of infantry, or of the given class. */
  corps: (faction: string, at: string, men: number, more?: Partial<Corps> & { class?: string }) => Corps;
}

const words = (text = ''): string[] => text.split(/\s+/).filter(Boolean);

function mapOf({ links, terrain = {}, seas, seaLinks }: Setup): MapPack {
  const pairs = words(links).map((pair) => pair.split('-') as [string, string?]);
  const ids = [...new Set(pairs.flat().filter((id) => id !== undefined))];
  return {
    unitKm: 1, home: [0, 0, 1, 1], bounds: [0, 0, 1, 1], zoom: { max: 3, mid: 1, near: 2 },
    provinces: ids.map((id, i) => ({ id, name: id.toUpperCase(), modern: '', px: i + 1, x: i * 10, y: 0, terrain: terrain[id] ?? 'plain' })),
    links: pairs.flatMap(([a, b]) => (b === undefined ? [] : [{ a, b, border: [] }])),
    seas: words(seas).map((id, i) => ({ id, name: id.toUpperCase(), px: 1001 + i, x: i * 10, y: 10 })),
    seaLinks: words(seaLinks).map((pair) => { const [a = '', b = ''] = pair.split('-'); return { a, b, border: [] }; }),
    regions: [], tiles: [], rivers: [], mountains: [], labels: [],
  };
}

/** A small world and an empty board, built without startGame() so rules can be tested one by one. */
export function testGame(setup: Setup): TestGame {
  const map = mapOf(setup);
  const p = (id: string) => {
    const index = [...map.provinces, ...map.seas].findIndex((place) => place.id === id);
    if (index < 0) throw new Error(`no place ${id}`);
    return index;
  };
  const names = Object.keys(setup.factions);
  const f = (id: string) => names.indexOf(id);
  const lands = names.map((name) => (setup.factions[name] ?? '').split(/\s+/).filter(Boolean));
  const factions: Faction[] = names.map((id, i) => ({
    id, name: id, color: '#112233', kind: setup.chieftains?.includes(id) ? 'chieftain' : 'major', capital: lands[i]?.[0] === undefined ? 0 : p(lands[i][0]), alive: true, culture: 'one', taxLevel: 'normal', taxed: { level: 'normal', turns: 5 }, isRebel: false, lord: null, sworn: 0, restless: 0, debt: 0, isSinking: false, tyranny: 0,
    money: setup.chieftains?.includes(id) ? 0 : (setup.money?.[id] ?? 1_000_000), tickets: setup.tickets?.[id] ?? 99,
  }));
  const owner = map.provinces.map((province) => lands.findIndex((list) => list.includes(province.id)) + 1);
  const buildings = map.provinces.map((province) => [...(setup.buildings?.[province.id] ?? [])]);
  const people = map.provinces.map(({ id }) => setup.people?.[id] ?? 10_000);
  const owners = Object.fromEntries(map.provinces.flatMap((province, i) => (owner[i] ? [[province.id, names[(owner[i] ?? 0) - 1] ?? '']] : [])));
  const bundle: Bundle = {
    manifest: { id: 'test', type: 'campaigns', name: 'Test', format: 1 },
    campaign: {
      map: 'm', rules: 'r', units: 'u', symbols: 's', era: 'now', calendar: null, unification: null, starts: null, stories: null, defaultFaction: names[0] ?? '', regionColors: {}, unownedName: 'Nobody', chieftains: null, rebels: { name: 'Rebels {province}', colors: ['#aa0000', '#00aa00', '#0000aa'] }, owners,
      cultures: [{ id: 'one', name: 'One' }, { id: 'other', name: 'Other' }], provinceCultures: Object.fromEntries(map.provinces.map(({ id }) => [id, 'one'])), religions: [], provinceReligions: {},
      factions: factions.map(({ id, name, color, capital, culture }) => ({ id, name, color, culture, religion: '', capital: map.provinces[capital]?.id ?? '' })),
      buildings: Object.fromEntries(map.provinces.map((province, i) => [province.id, buildings[i] ?? []])),
      population: Object.fromEntries(map.provinces.map(({ id }, i) => [id, people[i] ?? 0])),
    },
    map, hills: null, outlines: {}, rasters: [], balance: { ...testBalance(), ...(setup.tyrants ? {} : { tyranny: null }) },
    units: {
      eras: [{ id: 'now', name: 'Now' }],
      classes: Object.keys(CLASSES).map((id) => ({ id, name: id, eras: { now: id } })),
      buildings: BUILDINGS.map((id) => ({ id, name: id, note: '', showAt: 'near', isInside: !['wall', 'moat', 'farm', 'port'].includes(id) })),
      retired: ['granary'],
    },
    style: {} as Bundle['style'], stories: null, flags: {}, flagKit: null, symbolsDirs: [], rulesDirs: ['rules/co-ban'],
  };
  const w: World = { bundle, graph: buildGraph(map), rules: { ...shippedRules(), ai: setup.thinking ? shippedRules().ai : IDLE } };
  const s: GameState = {
    turn: 1, random: 7, difficulty: 'normal', player: 0, factions, owner, occupier: owner.map(() => 0), buildings,
    wall: buildings.map((list) => (list.includes('wall') ? 100 : 0)), repairing: owner.map(() => false), autoRepair: false, militiaLost: owner.map(() => 0), works: owner.map(() => null), stability: owner.map(() => 100), assimilation: owner.map(() => null), scars: owner.map(() => 0), garrison: owner.map((o) => (o === 0 ? 600 : 0)),
    people: [...people], peak: [...people], cultures: map.provinces.map(({ id }) => ({ ...(setup.cultures?.[id] ?? { one: 1 }) })),
    corps: [], nextCorpsId: 1, wars: [], alliances: [], opinions: {}, efforts: [], annexations: [], consents: [], ballots: [], pledges: owner.map(() => null), truces: [], refusals: [], peaceOffers: [], calls: [], parleys: [], renewals: [], allianceAsked: {}, outcome: null, boons: [], story: [], history: { since: 1, first: [], changes: [] },
  };
  const pair = (text: string): [number, number] => { const [a = '', b = ''] = text.split('-'); return [f(a), f(b)]; };
  s.wars = (setup.wars ?? []).map((text) => ({ sides: pair(text), since: 1, stakes: [emptyStake(), emptyStake()], helpers: [[], []], quiet: [0, 0] }));
  for (const text of setup.helpers ?? []) {
    const [war = '', helper = ''] = text.split(':');
    const [by, on] = pair(war);
    const found = s.wars.find(({ sides }) => sides.includes(by) && sides.includes(on));
    if (!found) throw new Error(`no war ${war}`);
    found.helpers[found.sides[0] === by ? 0 : 1].push({ faction: f(helper), men: 0, lost: 0, against: 0 });
  }
  s.alliances = (setup.alliances ?? []).map((text) => ({ sides: pair(text), until: 999, since: -99 }));

  for (const [lord, vassal] of (setup.vassals ?? []).map(pair)) {
    const country = factions[vassal];
    if (country) country.lord = lord;
  }

  const corps: TestGame['corps'] = (faction, at, men, more = {}) => {
    const { class: unitClass = 'foot', ...rest } = more;
    const id = s.nextCorpsId++;
    const units = rest.units ?? [{ class: unitClass, lag: 0, men }];
    const strength = units.reduce((sum, unit) => sum + unit.men, 0);
    const made: Corps = {
      id, faction: f(faction), number: s.corps.filter((c) => c.faction === f(faction)).length + 1, at: p(at), cameFrom: null,
      units, order: null, engaged: false, resting: false, cutOffTurns: 0, wins: 0, engines: 0, full: strength, raised: Math.max(strength, rest.full ?? 0), lost: 0, homes: { [p(at) < owner.length ? p(at) : 0]: men || 1 }, ...rest,
    };
    s.corps.push(made);
    return made;
  };
  s.history.first = [...s.owner];
  return { w, s, p, f, corps };
}

/** For tests about who fights whom. Tests about points use declareWar(). */
const emptyStake = (): Stake => ({ land: {}, capital: 0, landPoints: 0, men: 0, killed: 0, killedBy: {} });
export const warBetween = (s: GameState, a: number, b: number): War | undefined => s.wars.find(({ sides }) => sides.includes(a) && sides.includes(b));
