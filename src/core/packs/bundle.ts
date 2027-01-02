import { DAYS_PER_MONTH, MONTHS_PER_YEAR } from '../calendar.ts';
import { FOUNDED } from '../founding.ts';
import { Checker, type Json, type Place } from './checker.ts';
import { decodeRaster } from './raster.ts';
import type { PackSource } from './source.ts';
import { checkPictures, checkStoryCodes, readHeroes, readStories, type StoryPack } from './stories.ts';
import {
  ALLIANCE_NUMBERS, ASSIMILATION_NUMBERS, BOON_KINDS, BUILDING_ROLES, CHIEFTAIN_NUMBERS, COMBAT_NUMBERS, CUT_KINDS, DIFFICULTIES, DIFFICULTY_NUMBERS, ECONOMY_NUMBERS, MAX_RANKS, PEACE_NUMBERS, RAISE_NUMBERS, RECOVERY_NUMBERS, RELATION_NUMBERS, STABILITY_NUMBERS, START_NUMBERS, SUPPLY_NUMBERS, TAX_LEVELS, VASSAL_NUMBERS, CALL_NUMBERS, COUNCIL_NUMBERS, TYRANNY_NUMBERS, VOTE_NUMBERS, BATTLE_KINDS, TERRAINS, TOWN_LOOKS, TOWN_LOTS, WHOLE_KINDS, withNeeds,
} from './types.ts';
import type {
  Balance, Boon, Bundle, Calendar, Campaign, Catalog, Chieftains, Construction, Culture, Faction, FlagKit, FlagPart, Founding, Link, MapPack, Numbers, PackEntry, PackIssue, PackType, Point, Raster, Rank, SizeMark, Starts, SymbolStyle, Tile, Unification, UnitsPack,
} from './types.ts';

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Child values win key by key; lists are replaced as a whole. */
function merge(parent: Json, child: Json): Json {
  const result: Json = { ...parent };
  for (const [key, value] of Object.entries(child)) {
    const base = result[key];
    result[key] = isObject(base) && isObject(value) ? merge(base, value) : value;
  }
  return result;
}

interface Document { json: Json; check: Checker }
interface Checked<T> { value: T; check: Checker }
interface Layer extends Place { json: Json }

/** Finds which file supplied the value at `path`, following the same rules as merge(). Layers are child first. */
function layerOf(layers: Layer[], path: string): Place | undefined {
  let current = layers.map((layer) => ({ layer, value: layer.json }));
  for (const key of path.split(/[.[]/)) {
    const next: typeof current = [];
    for (const { layer, value } of current) {
      if (!Object.hasOwn(value, key)) continue;
      const child = value[key];
      if (isObject(child)) {
        next.push({ layer, value: child });
        continue;
      }
      // A list or plain value hides everything in the packs behind it.
      if (next.length === 0) return layer;
      break;
    }
    if (next.length === 0) break;
    current = next;
  }
  return current[0]?.layer;
}

class Loader {
  readonly source: PackSource;
  readonly catalog: Catalog;
  readonly issues: PackIssue[] = [];

  constructor(source: PackSource, catalog: Catalog) {
    this.source = source;
    this.catalog = catalog;
  }

  /** The pack followed by the packs it extends, nearest first. */
  chain(type: PackType, id: string): PackEntry[] {
    const chain: PackEntry[] = [];
    let entry = this.catalog.packs[type].get(id);
    while (entry) {
      chain.push(entry);
      const parentId = entry.manifest.extends;
      if (!parentId) return chain;
      const check = new Checker(entry.dir, `${entry.dir}/pack.json`, this.issues);
      if (chain.some((seen) => seen.manifest.id === parentId)) {
        check.error('extends', `Các gói kế thừa vòng tròn qua "${parentId}".`);
        return chain;
      }
      entry = this.catalog.packs[type].get(parentId);
      if (!entry) check.error('extends', `Không có gói "${parentId}" trong packs/${type}.`);
    }
    return chain;
  }

  /** Reads one JSON file through the chain. A child may leave the file out and use its parent's. */
  async document(chain: PackEntry[], file: string): Promise<Document | null> {
    const own = chain[0];
    if (!own) return null;
    const layers: Layer[] = [];
    let broken = false;
    for (const { dir } of chain) {
      const path = `${dir}/${file}`;
      const text = await this.source.readText(path);
      if (text === null) continue;
      const json = new Checker(dir, path, this.issues).parse(text);
      if (!json) broken = true;
      if (json) layers.push({ dir, path, json });
    }
    if (broken) return null;
    const ownPlace: Place = { dir: own.dir, path: `${own.dir}/${file}` };
    const check = new Checker(own.dir, ownPlace.path, this.issues, (path) => layerOf(layers, path) ?? ownPlace);
    if (layers.length === 0) {
      check.error('', 'Không tìm thấy file này.');
      return null;
    }
    return { json: layers.reduceRight<Json>((merged, layer) => merge(merged, layer.json), {}), check };
  }
}

function readMap({ json, check }: Document): MapPack {
  const zoom = check.record(json.zoom, 'zoom');
  const link = (item: unknown, path: string): Link => {
    const { a, b, border } = check.record(item, path);
    return { a: check.text(a, `${path}.a`), b: check.text(b, `${path}.b`), border: check.list(border, `${path}.border`, (v, at) => check.point(v, at)) };
  };
  const map: MapPack = {
    unitKm: check.positive(json.unitKm, 'unitKm'),
    home: check.box(json.home, 'home'),
    bounds: check.box(json.bounds, 'bounds'),
    zoom: {
      max: check.positive(zoom.max, 'zoom.max'), mid: check.positive(zoom.mid, 'zoom.mid'), near: check.positive(zoom.near, 'zoom.near'),
      ...(zoom.names === undefined ? {} : { names: check.positive(zoom.names, 'zoom.names') }), ...(zoom.close === undefined ? {} : { close: check.positive(zoom.close, 'zoom.close') }),
    },
    provinces: check.list(json.provinces, 'provinces', (item, path) => {
      const p = check.record(item, path);
      return {
        id: check.id(p.id, `${path}.id`), name: check.text(p.name, `${path}.name`), modern: typeof p.modern === 'string' ? p.modern : '',
        px: check.integer(p.px, `${path}.px`, 1, 65535), x: check.number(p.x, `${path}.x`), y: check.number(p.y, `${path}.y`),
        terrain: p.terrain === undefined ? 'plain' : check.oneOf(p.terrain, `${path}.terrain`, TERRAINS),
      };
    }),
    links: check.list(json.links, 'links', link),
    seas: json.seas === undefined ? [] : check.list(json.seas, 'seas', (item, path) => {
      const sea = check.record(item, path);
      return {
        id: check.id(sea.id, `${path}.id`), name: check.text(sea.name, `${path}.name`), px: check.integer(sea.px, `${path}.px`, 1, 65535),
        x: check.number(sea.x, `${path}.x`), y: check.number(sea.y, `${path}.y`),
      };
    }),
    seaLinks: json.seaLinks === undefined ? [] : check.list(json.seaLinks, 'seaLinks', link),
    regions: check.list(json.regions, 'regions', (item, path) => {
      const region = check.record(item, path);
      return {
        id: check.id(region.id, `${path}.id`), code: check.integer(region.code, `${path}.code`, 2, 255), name: check.text(region.name, `${path}.name`),
        x: check.number(region.x, `${path}.x`), y: check.number(region.y, `${path}.y`),
      };
    }),
    tiles: check.list(json.tiles, 'tiles', (item, path): Tile => {
      const tile = check.record(item, path);
      return {
        layer: check.oneOf(tile.layer, `${path}.layer`, ['provinces', 'base', 'seas']), file: check.text(tile.file, `${path}.file`),
        x: check.number(tile.x, `${path}.x`), y: check.number(tile.y, `${path}.y`), w: check.positive(tile.w, `${path}.w`), h: check.positive(tile.h, `${path}.h`),
        cols: check.integer(tile.cols, `${path}.cols`, 1, 16384), rows: check.integer(tile.rows, `${path}.rows`, 1, 16384),
      };
    }),
    rivers: check.list(json.rivers, 'rivers', (item, path) => {
      const river = check.record(item, path);
      return {
        name: typeof river.name === 'string' ? river.name : '', width: check.positive(river.width, `${path}.width`),
        lines: check.list(river.lines, `${path}.lines`, (line, at) => check.list(line, at, (v, on) => check.point(v, on))),
      };
    }),
    mountains: check.list(json.mountains, 'mountains', (item, path) => check.triple(item, path)),
    labels: check.list(json.labels, 'labels', (item, path) => {
      const label = check.record(item, path);
      return {
        text: check.text(label.text, `${path}.text`), x: check.number(label.x, `${path}.x`), y: check.number(label.y, `${path}.y`),
        kind: check.oneOf(label.kind, `${path}.kind`, ['sea', 'land']),
        ...(label.maxZoom === undefined ? {} : { maxZoom: check.positive(label.maxZoom, `${path}.maxZoom`) }),
      };
    }),
  };

  // Zones are places like provinces, so they may not share an id or a number with one.
  const places = [...map.provinces, ...map.seas];
  const pathOf = (i: number) => (i < map.provinces.length ? `provinces[${i}]` : `seas[${i - map.provinces.length}]`);
  check.unique(places, (place) => place.id, (i) => `${pathOf(i)}.id`);
  check.unique(places, (place) => place.px, (i) => `${pathOf(i)}.px`);
  check.unique(map.regions, (r) => r.code, (i) => `regions[${i}].code`);
  if (map.provinces.length === 0) check.error('provinces', 'Bản đồ cần ít nhất một tỉnh.');
  const zoomsAreValid = Object.values(map.zoom).every((k) => k > 0);
  const { names, mid, near, close, max } = map.zoom;
  const steps = [names ?? mid, mid, near, close ?? max, max];
  if (zoomsAreValid && steps.some((step, i) => step > (steps[i + 1] ?? step))) check.error('zoom', 'Cần theo thứ tự names ≤ mid ≤ near ≤ close ≤ max.');
  const ids = new Set(map.provinces.map((p) => p.id));
  map.links.forEach((link, i) => {
    check.known(link.a, ids, `links[${i}].a`, 'tỉnh');
    check.known(link.b, ids, `links[${i}].b`, 'tỉnh');
  });
  const all = new Set(places.map((place) => place.id));
  map.seaLinks.forEach((link, i) => {
    check.known(link.a, all, `seaLinks[${i}].a`, 'tỉnh hay vùng biển');
    check.known(link.b, all, `seaLinks[${i}].b`, 'tỉnh hay vùng biển');
    if (ids.has(link.a) && ids.has(link.b)) check.error(`seaLinks[${i}]`, 'Đường biển phải có ít nhất một đầu là vùng biển.');
  });
  return map;
}

/** Every number used in the rasters of one layer. */
function codesIn(rasters: Raster[], layer: Tile['layer']): Set<number> {
  const seen = new Uint8Array(65536);
  for (const { tile, data } of rasters) {
    if (tile.layer !== layer) continue;
    for (let i = 0; i < data.length; i++) seen[data[i] as number] = 1;
  }
  const codes = new Set<number>();
  seen.forEach((used, code) => used && codes.add(code));
  return codes;
}

/** How far the shares of a province may be from adding up to 1. */
const SHARES_PRECISION = 0.001;
const LISTED_CODES = 8;
function warnUndeclared(check: Checker, path: string, codes: Set<number>, declared: Set<number>, effect: string): void {
  const unknown = [...codes].filter((code) => !declared.has(code));
  if (unknown.length === 0) return;
  const more = unknown.length > LISTED_CODES ? ` và ${unknown.length - LISTED_CODES} số nữa` : '';
  check.warn(path, `Ảnh mã có số chưa khai báo: ${unknown.slice(0, LISTED_CODES).join(', ')}${more}. ${effect}`);
}

async function readRasters(loader: Loader, chain: PackEntry[], map: MapPack, check: Checker): Promise<Raster[]> {
  const rasters: Raster[] = [];
  for (const tile of map.tiles) {
    let dir = chain[0]?.dir ?? '';
    let bytes: Uint8Array | null = null;
    for (const entry of chain) {
      bytes = await loader.source.readBytes(`${entry.dir}/${tile.file}`);
      dir = entry.dir;
      if (bytes) break;
    }
    const fileCheck = new Checker(dir, `${dir}/${tile.file}`, loader.issues);
    if (!bytes) {
      fileCheck.error('', 'Không tìm thấy file này.');
      continue;
    }
    try {
      rasters.push({ tile, data: await decodeRaster(bytes, tile.cols, tile.rows) });
    } catch (cause) {
      fileCheck.error('', cause instanceof RangeError || cause instanceof TypeError ? 'File hỏng, không giải nén được.' : String(cause instanceof Error ? cause.message : cause));
    }
  }

  // Only meaningful when every province tile could be read.
  if (rasters.length === map.tiles.length) {
    const codes = codesIn(rasters, 'provinces');
    map.provinces.forEach((province, i) => {
      if (!codes.has(province.px)) check.warn(`provinces[${i}].px`, `Tỉnh "${province.name}" không có điểm nào trong ảnh mã nên không hiện trên bản đồ.`);
    });
    warnUndeclared(check, 'provinces', codes, new Set([0, ...map.provinces.map((p) => p.px)]), 'Phần đất đó hiện như vô chủ và không bấm chọn được.');
    const seaCodes = codesIn(rasters, 'seas');
    map.seas.forEach((sea, i) => {
      if (!seaCodes.has(sea.px)) check.warn(`seas[${i}].px`, `Vùng biển "${sea.name}" không có điểm nào trong ảnh mã nên không bấm chọn được.`);
    });
    warnUndeclared(check, 'seas', seaCodes, new Set([0, ...map.seas.map((sea) => sea.px)]), 'Phần biển đó không bấm chọn được.');
    warnUndeclared(check, 'regions', codesIn(rasters, 'base'), new Set([0, 1, ...map.regions.map((r) => r.code)]), 'Phần đó được tô như đất thường.');
  }
  return rasters;
}

function readOutlines({ json, check }: Document, map: MapPack): Record<string, Point[][]> {
  const outlines = check.dictionary(json, '', (rings, path) => check.list(rings, path, (ring, at) => check.list(ring, at, (v, on) => check.point(v, on))));
  for (const province of map.provinces) if (!outlines[province.id]) check.warn(province.id, `Thiếu đường biên của tỉnh "${province.name}".`);
  return outlines;
}

const isPoint = (value: unknown): value is Point => Array.isArray(value) && value.length === 2 && value.every((one) => Number.isFinite(one));
const isLoop = (value: unknown): value is Point[] => Array.isArray(value) && value.length > 2 && value.every(isPoint);

/** hills.json of a map, which may be left out. It is only looks, so a file that is not right is left out as well, with a warning. */
async function readHills({ source, issues }: Loader, chain: PackEntry[]): Promise<Point[][][] | null> {
  for (const { dir } of chain) {
    const path = `${dir}/hills.json`;
    const text = await source.readText(path);
    if (text === null) continue;
    const levels = parsed(text)?.levels;
    if (Array.isArray(levels) && levels.every((loops) => Array.isArray(loops) && loops.every(isLoop))) return levels as Point[][][];
    new Checker(dir, path, issues).warn('levels', 'Hình núi không đọc được, nên bản đồ dùng dấu núi.');
    return null;
  }
  return null;
}
const parsed = (text: string): { levels?: unknown } | null => {
  try {
    return JSON.parse(text) as { levels?: unknown } | null;
  } catch {
    return null;
  }
};

/** An object that must hold every one of `keys`, each a number from 0 up, or any number when `signed`. */
function readNumbers<const Keys extends readonly string[]>(check: Checker, value: unknown, path: string, keys: Keys, signed = false): Numbers<Keys> {
  const json = check.record(value, path);
  return Object.fromEntries(keys.map((key) => [key, signed ? check.number(json[key], `${path}.${key}`) : check.amount(json[key], `${path}.${key}`)])) as Numbers<Keys>;
}

function readRanks(value: unknown, check: Checker): Rank[] {
  const ranks = check.list(value, 'ranks', (item, path) => {
    const json = check.record(item, path);
    return { name: check.text(json.name, `${path}.name`), wins: check.positive(json.wins, `${path}.wins`), bonus: check.amount(json.bonus, `${path}.bonus`) };
  });
  if (ranks.length > MAX_RANKS) check.error('ranks', `Bản đồ chỉ có hình cho ${MAX_RANKS} cấp bậc.`);
  ranks.forEach(({ wins }, i) => {
    if (i > 0 && wins <= (ranks[i - 1]?.wins ?? 0)) check.error(`ranks[${i}].wins`, 'Số trận thắng phải tăng dần.');
  });
  return ranks;
}

/** Money is counted in whole coins, and a save that holds anything else is not opened. */
const MAX_PRICE = 1_000_000_000;
const MAX_BUILDING_TURNS = 1000;
const MOST_TICKETS = 99;

function readConstruction(value: unknown, check: Checker): Record<string, Construction> {
  const construction = check.dictionary(value, 'construction', (item, path) => {
    const json = check.record(item, path);
    const needs = json.needs === undefined || json.needs === null ? null : check.text(json.needs, `${path}.needs`);
    return {
      price: check.integer(json.price, `${path}.price`, 0, MAX_PRICE), turns: check.integer(json.turns, `${path}.turns`, 1, MAX_BUILDING_TURNS), needs,
      tax: check.amount(json.tax, `${path}.tax`), growth: check.amount(json.growth, `${path}.growth`),
      money: json.money === undefined ? 0 : check.amount(json.money, `${path}.money`), coast: json.coast === undefined ? false : check.yesNo(json.coast, `${path}.coast`),
    };
  });
  const listed = new Set(Object.keys(construction));
  for (const [id, { needs }] of Object.entries(construction)) {
    if (needs === null) continue;
    check.known(needs, listed, `construction.${id}.needs`, 'công trình');
    // Whatever is needed, directly or not, must not need this building in turn.
    if (withNeeds({ construction }, needs).includes(id)) check.error(`construction.${id}.needs`, `Điều kiện vòng tròn: "${id}" cần chính nó mới xây được.`);
  }
  return construction;
}

function readBoon(item: unknown, path: string, check: Checker): Boon {
  const json = check.record(item, path);
  const known = check.issues.length;
  const boon: Boon = { kind: check.oneOf(json.kind, `${path}.kind`, BOON_KINDS), value: check.positive(json.value, `${path}.value`), buildings: json.buildings === undefined ? [] : check.list(json.buildings, `${path}.buildings`, (v, at) => check.text(v, at)) };
  if (check.issues.length > known) return boon;
  if (CUT_KINDS.includes(boon.kind) && boon.value >= 1) check.error(`${path}.value`, 'Phần giảm phải nhỏ hơn 1.');
  if (WHOLE_KINDS.includes(boon.kind) && !Number.isInteger(boon.value)) check.error(`${path}.value`, 'Cần số nguyên.');
  if (boon.kind === 'build' && boon.buildings.length === 0) check.error(`${path}.buildings`, 'Cần ít nhất một công trình được giảm giá.');
  return boon;
}

/** Tickets are whole, and so are the turns between them. */
function readTickets(value: unknown, check: Checker): Balance['tickets'] {
  const json = check.record(value, 'tickets');
  const [start, most] = (['start', 'most'] as const).map((key) => check.integer(json[key], `tickets.${key}`, 0, MOST_TICKETS)) as [number, number];
  return { start, most, every: check.integer(json.every, 'tickets.every', 1, 999) };
}

const MOST_RESENTED = 100;
/** Levels lie between 0 and 100, and only the change of friendliness may be negative. */
function readTyranny(value: unknown, check: Checker): Balance['tyranny'] {
  const numbers = readNumbers(check, value, 'tyranny', TYRANNY_NUMBERS, true);
  for (const key of TYRANNY_NUMBERS) if (key !== 'resentment' && numbers[key] < 0) check.error(`tyranny.${key}`, 'Cần số từ 0 trở lên.');
  for (const key of ['resentedAt', 'warnAt', 'punishedAt', 'afterPeace', 'restrainedAt'] as const) if (numbers[key] > MOST_RESENTED) check.error(`tyranny.${key}`, 'Cần số từ 0 đến 100.');
  if (numbers.demandAt > 1) check.error('tyranny.demandAt', 'Cần số từ 0 đến 1.');
  if (numbers.afterPeace >= numbers.punishedAt) check.error('tyranny.afterPeace', 'Phải nhỏ hơn punishedAt, nếu không thì bị thảo phạt mãi.');
  return numbers;
}

const MOST_FOUNDED = 99;
function readFounding(value: unknown, check: Checker): Founding {
  const json = check.record(value, 'founding');
  return {
    extra: check.integer(json.extra, 'founding.extra', 0, MOST_FOUNDED), people: check.integer(json.people, 'founding.people', 0, MAX_PEOPLE),
    buildings: check.list(json.buildings, 'founding.buildings', (v, path) => check.text(v, path)),
  };
}

function readBalance({ json, check }: Document): Balance {
  const power = (field: 'attack' | 'defence') => check.dictionary(json[field], field, (v, path) => check.amount(v, path));
  const roles = check.record(json.buildings, 'buildings');
  const difficulty = check.record(json.difficulty, 'difficulty');
  const start = check.record(json.start, 'start');
  const economy = check.record(json.economy, 'economy');
  const taxLevels = check.record(json.taxLevels, 'taxLevels');
  const perClass = (field: 'wages' | 'prices') => check.dictionary(economy[field], `economy.${field}`, (v, path) => check.amount(v, path));
  const balance: Balance = {
    marchSpeed: check.dictionary(json.marchSpeed, 'marchSpeed', (v, path) => check.positive(v, path)), attack: power('attack'), defence: power('defence'),
    jointAttackBonus: check.list(json.jointAttackBonus, 'jointAttackBonus', (v, path) => check.number(v, path)),
    buildings: {
      ...(Object.fromEntries(BUILDING_ROLES.map((role) => [role, check.text(roles[role], `buildings.${role}`)])) as Omit<Balance['buildings'], 'farm'>),
      farm: roles.farm === undefined || roles.farm === null ? null : check.text(roles.farm, 'buildings.farm'),
    },
    siegeClass: check.text(json.siegeClass, 'siegeClass'), regularClass: check.text(json.regularClass, 'regularClass'), levyClass: check.text(json.levyClass, 'levyClass'), cavalryClass: check.text(json.cavalryClass, 'cavalryClass'),
    combat: readNumbers(check, json.combat, 'combat', COMBAT_NUMBERS),
    supply: readNumbers(check, json.supply, 'supply', SUPPLY_NUMBERS),
    peace: readNumbers(check, json.peace, 'peace', PEACE_NUMBERS),
    difficulty: Object.fromEntries(DIFFICULTIES.map((level) => [level, readNumbers(check, difficulty[level], `difficulty.${level}`, DIFFICULTY_NUMBERS)])) as Balance['difficulty'],
    chieftains: readNumbers(check, json.chieftains, 'chieftains', CHIEFTAIN_NUMBERS),
    start: {
      ...readNumbers(check, json.start, 'start', START_NUMBERS),
      mixes: check.list(start.mixes, 'start.mixes', (mix, at) => check.list(mix, at, (item, path) => {
        const part = check.record(item, path);
        return { class: check.text(part.class, `${path}.class`), lag: check.integer(part.lag, `${path}.lag`, 0, 99), share: check.positive(part.share, `${path}.share`) };
      })),
    },
    raise: readNumbers(check, json.raise, 'raise', RAISE_NUMBERS),
    recovery: readNumbers(check, json.recovery, 'recovery', RECOVERY_NUMBERS),
    cultureMix: check.amount(json.cultureMix, 'cultureMix'),
    ranks: readRanks(json.ranks, check),
    construction: readConstruction(json.construction, check),
    economy: { ...readNumbers(check, json.economy, 'economy', ECONOMY_NUMBERS), growth: readNumbers(check, economy.growth, 'economy.growth', TERRAINS), wages: perClass('wages'), prices: perClass('prices') },
    taxLevels: Object.fromEntries(TAX_LEVELS.map((level) => {
      const row = check.record(taxLevels[level], `taxLevels.${level}`);
      return [level, { rate: check.amount(row.rate, `taxLevels.${level}.rate`), stability: check.number(row.stability, `taxLevels.${level}.stability`) }];
    })) as Balance['taxLevels'],
    stability: readNumbers(check, json.stability, 'stability', STABILITY_NUMBERS, true),
    assimilation: readNumbers(check, json.assimilation, 'assimilation', ASSIMILATION_NUMBERS),
    buildable: check.list(json.buildable, 'buildable', (v, path) => check.text(v, path)),
    buildableOccupied: check.list(json.buildableOccupied, 'buildableOccupied', (v, path) => check.text(v, path)),
    maxAllies: check.amount(json.maxAllies, 'maxAllies'),
    relations: readNumbers(check, json.relations, 'relations', RELATION_NUMBERS, true),
    alliance: readNumbers(check, json.alliance, 'alliance', ALLIANCE_NUMBERS, true),
    vassals: readNumbers(check, json.vassals, 'vassals', VASSAL_NUMBERS),
    tickets: readTickets(json.tickets, check),
    vote: readNumbers(check, json.vote, 'vote', VOTE_NUMBERS),
    calls: readNumbers(check, json.calls, 'calls', CALL_NUMBERS, true),
    council: readNumbers(check, json.council, 'council', COUNCIL_NUMBERS, true),
    tyranny: json.tyranny === undefined ? null : readTyranny(json.tyranny, check),
    boons: json.boons === undefined ? {} : check.dictionary(json.boons, 'boons', (v, path) => readBoon(v, path, check)),
    founding: json.founding === undefined ? null : readFounding(json.founding, check),
  };
  const { minProvinces, maxProvinces } = balance.chieftains;
  if (!Number.isInteger(balance.economy.startMoney)) check.error('economy.startMoney', 'Cần số nguyên.');
  for (const key of ['guardMen', 'warnTurns', 'rebelShare', 'rebelMin', 'rebelMoney'] as const) check.amount(balance.stability[key], `stability.${key}`);
  for (const key of ['ceded', 'fought', 'stormed'] as const) {
    const value = check.amount(balance.stability[key], `stability.${key}`);
    if (value > 100) check.error(`stability.${key}`, 'Cần số từ 0 đến 100.');
  }
  if (!Number.isInteger(balance.stability.rebelMoney)) check.error('stability.rebelMoney', 'Cần số nguyên.');
  if (Object.keys(check.record(json.assimilation, 'assimilation')).length > 0) check.integer(balance.assimilation.turns, 'assimilation.turns', 1, 999);
  // Prices are divided by these. A missing one has been reported already.
  if (economy.moneyPerPoint === 0) check.error('economy.moneyPerPoint', 'Cần số lớn hơn 0.');
  if (check.record(json.peace, 'peace').menPerPoint === 0) check.error('peace.menPerPoint', 'Cần số lớn hơn 0.');
  if (Object.keys(check.record(json.relations, 'relations')).length > 0 && balance.relations.driftTurns < 1) check.error('relations.driftTurns', 'Cần ít nhất 1 lượt.');
  const vassals = check.record(json.vassals, 'vassals');
  for (const key of ['restlessTurns', 'annexTurns'] as const) {
    if (typeof vassals[key] === 'number' && !(Number.isInteger(vassals[key]) && vassals[key] >= 1)) check.error(`vassals.${key}`, 'Cần ít nhất 1 lượt.');
  }
  const vote = check.record(json.vote, 'vote');
  for (const key of ['step', 'stepMost', 'spareTurns', 'maxWishes', 'warnTurns'] as const) {
    if (typeof vote[key] === 'number' && !(Number.isInteger(vote[key]) && vote[key] >= 1)) check.error(`vote.${key}`, 'Cần số nguyên từ 1 trở lên.');
  }
  const { retry } = check.record(json.calls, 'calls');
  if (typeof retry === 'number' && !(Number.isInteger(retry) && retry >= 1)) check.error('calls.retry', 'Cần ít nhất 1 lượt.');
  const council = check.record(json.council, 'council');
  for (const key of ['splitAfter', 'retry'] as const) {
    if (typeof council[key] === 'number' && !(Number.isInteger(council[key]) && council[key] >= 1)) check.error(`council.${key}`, 'Cần số nguyên từ 1 trở lên.');
  }
  if (typeof council.mostWeight === 'number' && !(council.mostWeight > 0 && council.mostWeight <= 1)) check.error('council.mostWeight', 'Cần số trên 0, tối đa 1.');
  if (vote.peoplePerPoint === 0) check.error('vote.peoplePerPoint', 'Cần số lớn hơn 0.');
  if (minProvinces > maxProvinces) check.error('chieftains', 'minProvinces không được lớn hơn maxProvinces.');
  if (Array.isArray(start.mixes) && !balance.start.mixes.some((mix) => mix.length > 0)) check.error('start.mixes', 'Cần ít nhất một đội hình đầu ván.');
  return balance;
}

/** Class and building codes in the balance file must exist in the units pack of the same campaign. */
function checkBalanceCodes({ value: balance, check }: Checked<Balance>, units: UnitsPack): void {
  const classes = new Set(units.classes.map((unit) => unit.id));
  const buildings = new Set(units.buildings.map((building) => building.id));
  const perClass = { marchSpeed: balance.marchSpeed, attack: balance.attack, defence: balance.defence, 'economy.wages': balance.economy.wages, 'economy.prices': balance.economy.prices };
  for (const [field, numbers] of Object.entries(perClass)) {
    for (const id of Object.keys(numbers)) check.known(id, classes, `${field}.${id}`, 'binh chủng');
    const missing = [...classes].filter((id) => !Object.hasOwn(numbers, id));
    if (missing.length > 0) check.error(field, `Thiếu số cho binh chủng: ${missing.join(', ')}.`);
  }
  for (const field of ['siegeClass', 'regularClass', 'levyClass', 'cavalryClass'] as const) check.known(balance[field], classes, field, 'binh chủng');
  balance.start.mixes.forEach((mix, i) => mix.forEach((part, j) => check.known(part.class, classes, `start.mixes[${i}][${j}].class`, 'binh chủng')));
  for (const role of BUILDING_ROLES) check.known(balance.buildings[role], buildings, `buildings.${role}`, 'công trình');
  if (balance.buildings.farm !== null) check.known(balance.buildings.farm, buildings, 'buildings.farm', 'công trình');
  for (const field of ['buildable', 'buildableOccupied'] as const) balance[field].forEach((id, i) => check.known(id, buildings, `${field}[${i}]`, 'công trình'));
  const inside = units.buildings.filter(({ id, isInside }) => isInside && id !== balance.buildings.citadel);
  if (inside.length > TOWN_LOTS) check.warn('buildings', `Trong thành chỉ có chỗ cho ${TOWN_LOTS} loại công trình ngoài Thành, nên cận cảnh không vẽ: ${inside.slice(TOWN_LOTS).map(({ name }) => name).join(', ')}.`);
  for (const id of Object.keys(balance.construction)) check.known(id, buildings, `construction.${id}`, 'công trình');
  for (const [id, boon] of Object.entries(balance.boons)) boon.buildings.forEach((building, i) => check.known(building, buildings, `boons.${id}.buildings[${i}]`, 'công trình'));
  balance.founding?.buildings.forEach((id, i, all) => {
    const path = `founding.buildings[${i}]`;
    check.known(id, buildings, path, 'công trình');
    const needs = balance.construction[id]?.needs;
    if (needs && !all.includes(needs)) check.error(path, `Công trình "${id}" cần có "${needs}" trong cùng danh sách.`);
  });
  const unpriced = [...new Set([...balance.buildable, ...balance.buildableOccupied])].filter((id) => !Object.hasOwn(balance.construction, id));
  if (unpriced.length > 0) check.error('construction', `Thiếu giá của công trình: ${unpriced.join(', ')}.`);
}

/** `era` is the one of the campaign: a building may have another name in it. */
function readUnits(units: Document, buildings: Document, era: string): UnitsPack {
  const { json, check } = units;
  const names: Record<string, string>[] = [];
  const pack: UnitsPack = {
    eras: check.list(json.eras, 'eras', (item, path) => {
      const era = check.record(item, path);
      return { id: check.id(era.id, `${path}.id`), name: check.text(era.name, `${path}.name`) };
    }),
    classes: check.list(json.classes, 'classes', (item, path) => {
      const unit = check.record(item, path);
      return { id: check.id(unit.id, `${path}.id`), name: check.text(unit.name, `${path}.name`), eras: check.dictionary(unit.eras, `${path}.eras`, (v, at) => check.text(v, at)) };
    }),
    buildings: buildings.check.list(buildings.json.buildings, 'buildings', (item, path) => {
      const building = buildings.check.record(item, path);
      const own = building.names === undefined ? {} : buildings.check.dictionary(building.names, `${path}.names`, (v, at) => buildings.check.text(v, at));
      names.push(own);
      const name = buildings.check.text(building.name, `${path}.name`);
      return {
        id: buildings.check.id(building.id, `${path}.id`), name: own[era] ?? name, note: typeof building.note === 'string' ? building.note : '',
        showAt: buildings.check.oneOf(building.showAt, `${path}.showAt`, ['mid', 'near']),
        isInside: building.inside === undefined ? true : buildings.check.yesNo(building.inside, `${path}.inside`),
      };
    }),
    retired: buildings.json.retired === undefined ? [] : buildings.check.list(buildings.json.retired, 'retired', (item, path) => buildings.check.id(item, path)),
  };
  check.unique(pack.eras, (e) => e.id, (i) => `eras[${i}].id`);
  check.unique(pack.classes, (c) => c.id, (i) => `classes[${i}].id`);
  buildings.check.unique(pack.buildings, (b) => b.id, (i) => `buildings[${i}].id`);
  pack.retired.forEach((id, i) => {
    if (pack.buildings.some((building) => building.id === id)) buildings.check.error(`retired[${i}]`, `Công trình "${id}" vẫn còn trong danh sách buildings.`);
  });
  const eras = new Set(pack.eras.map((era) => era.id));
  pack.classes.forEach((unit, i) => Object.keys(unit.eras).forEach((era) => check.known(era, eras, `classes[${i}].eras.${era}`, 'thời kỳ')));
  names.forEach((own, i) => Object.keys(own).forEach((id) => buildings.check.known(id, eras, `buildings[${i}].names.${id}`, 'thời kỳ')));
  return pack;
}

const SIZE_MARK = /^(I{1,4}|X{1,4})$/;
function readSizeMarks(value: unknown, check: Checker): SizeMark[] {
  const marks = check.list(value, 'sizeMarks', (item, path) => {
    const json = check.record(item, path);
    const mark = check.text(json.mark, `${path}.mark`);
    if (mark && !SIZE_MARK.test(mark)) check.error(`${path}.mark`, 'Dấu cấp quân chỉ gồm 1 tới 4 chữ I, hoặc 1 tới 4 chữ X.');
    return { from: check.amount(json.from, `${path}.from`), mark };
  });
  if (Array.isArray(value) && marks[0]?.from !== 0) check.error('sizeMarks[0].from', 'Dấu đầu tiên phải tính từ 0 quân.');
  marks.forEach(({ from }, i) => {
    if (i > 0 && from <= (marks[i - 1]?.from ?? 0)) check.error(`sizeMarks[${i}].from`, 'Số quân phải tăng dần.');
  });
  return marks;
}

const readStyle = ({ json, check }: Document): SymbolStyle => ({
  sea: check.color(json.sea, 'sea'), coast: check.color(json.coast, 'coast'), land: check.color(json.land, 'land'), unowned: check.color(json.unowned, 'unowned'),
  river: check.color(json.river, 'river'), mountain: check.color(json.mountain, 'mountain'), ink: check.color(json.ink, 'ink'), clothColor: check.color(json.clothColor, 'clothColor'),
  allyColor: check.color(json.allyColor, 'allyColor'), enemyColor: check.color(json.enemyColor, 'enemyColor'),
  neutralColor: check.color(json.neutralColor, 'neutralColor'), sizeMarks: readSizeMarks(json.sizeMarks, check),
  provinceBorderPx: check.positive(json.provinceBorderPx, 'provinceBorderPx'), factionBorderPx: check.positive(json.factionBorderPx, 'factionBorderPx'),
  battleEras: json.battleEras === undefined ? {} : Object.fromEntries(Object.entries(check.record(json.battleEras, 'battleEras')).map(([era, kind]) => [era, check.oneOf(kind, `battleEras.${era}`, BATTLE_KINDS)])),
  townEras: json.townEras === undefined ? {} : Object.fromEntries(Object.entries(check.record(json.townEras, 'townEras')).map(([era, look]) => [era, check.oneOf(look, `townEras.${era}`, TOWN_LOOKS)])),
});

const PATH_DATA = /^[MLHVCSQTAZe\d\s,.+-]*$/i;
function readFlagKit({ json, check }: Document): FlagKit {
  const colors = (field: 'paints' | 'inks') => check.list(json[field], field, (v, path) => check.color(v, path));
  const parts = (field: 'designs' | 'emblems') => check.list(json[field], field, (item, path): FlagPart => {
    const part = check.record(item, path);
    const d = typeof part.d === 'string' && PATH_DATA.test(part.d) ? part.d : null;
    if (d === null) check.error(`${path}.d`, 'Cần đường vẽ SVG, chỉ gồm lệnh đường và số.');
    return { id: check.id(part.id, `${path}.id`), name: check.text(part.name, `${path}.name`), d: d ?? '' };
  });
  const kit: FlagKit = { paints: colors('paints'), inks: colors('inks'), designs: parts('designs'), emblems: parts('emblems') };
  for (const field of ['paints', 'inks', 'designs'] as const) if (Array.isArray(json[field]) && kit[field].length === 0) check.error(field, 'Danh sách này không được rỗng.');
  for (const field of ['designs', 'emblems'] as const) check.unique(kit[field], ({ id }) => id, (i) => `${field}[${i}].id`);
  return kit;
}

function readNewcomers(value: unknown, field: 'chieftains' | 'rebels', check: Checker): Chieftains | null {
  if (value === undefined) return null;
  const json = check.record(value, field);
  const name = check.text(json.name, `${field}.name`);
  if (name && name.split('{province}').length !== 2) check.error(`${field}.name`, 'Tên phải chứa đúng một chỗ "{province}", game thay bằng tên tỉnh trung tâm.');
  const colors = check.list(json.colors, `${field}.colors`, (v, path) => check.color(v, path));
  if (Array.isArray(json.colors) && colors.length === 0) check.error(`${field}.colors`, 'Cần ít nhất một màu.');
  return { name, colors };
}

const MAX_YEAR = 9999;
function readCalendar(value: unknown, check: Checker): Calendar {
  const json = check.record(value, 'calendar');
  return {
    year: check.integer(json.year, 'calendar.year', 0, MAX_YEAR), month: check.integer(json.month, 'calendar.month', 1, MONTHS_PER_YEAR),
    day: check.integer(json.day, 'calendar.day', 1, DAYS_PER_MONTH), daysPerTurn: check.integer(json.daysPerTurn, 'calendar.daysPerTurn', 1, 366),
  };
}

function readUnification(value: unknown, calendar: Calendar | null, check: Checker): Unification {
  const json = check.record(value, 'unification');
  const unification: Unification = { year: check.integer(json.year, 'unification.year', 0, MAX_YEAR), text: check.text(json.text, 'unification.text') };
  if (!calendar) check.error('unification', 'Muốn so với chính sử thì chiến dịch phải có calendar.');
  if (calendar && Number.isInteger(json.year) && unification.year < calendar.year) check.error('unification.year', 'Năm của chính sử không được trước năm bắt đầu.');
  return unification;
}

const MAX_PEOPLE = 1e9;
function readStarts(value: unknown, check: Checker): Starts {
  const json = check.record(value, 'starts');
  const percent = (v: unknown, path: string): number => {
    const number = check.amount(v, path);
    if (number > 100) check.error(path, 'Cần số từ 0 tới 100.');
    return number;
  };
  const empty = check.dictionary(json.empty, 'starts.empty', (v, path) => {
    const list = check.list(v, path, percent);
    if (Array.isArray(v) && (list.length < 1 || list.length > 2)) check.error(path, 'Cần một hoặc hai số: khi có 1 tỉnh, và khi có 3 tỉnh.');
    return list;
  });
  return { lords: check.dictionary(json.lords, 'starts.lords', percent), empty };
}

/** What the people of provinces and the lords can belong to: a campaign may name some of each, and then says it of every one. */
const BELONGINGS = { culture: { list: 'cultures', provinces: 'provinceCultures', name: 'văn hóa' }, religion: { list: 'religions', provinces: 'provinceReligions', name: 'tôn giáo' } } as const;
type Belonging = keyof typeof BELONGINGS;
const BELONGING_KEYS = Object.keys(BELONGINGS) as Belonging[];

/** One for the whole province, or the share of each, which add up to 1. */
function readShares(value: unknown, path: string, check: Checker, name: string): string | Record<string, number> {
  if (typeof value !== 'object' || value === null) return check.text(value, path);
  const shares = check.dictionary(value, path, (v, at) => check.positive(v, at));
  const sum = Object.values(shares).reduce((all, share) => all + share, 0);
  if (Math.abs(sum - 1) > SHARES_PRECISION) check.error(path, `Tổng các phần ${name} phải bằng 1, đang là ${sum}.`);
  return shares;
}

/** The names and what every province belongs to. */
function readBelonging({ json, check }: Document, key: Belonging): { list: Culture[]; provinces: Record<string, string | Record<string, number>> } {
  const { list, provinces, name } = BELONGINGS[key];
  if (json[list] === undefined) return { list: [], provinces: {} };
  return {
    list: check.list(json[list], list, (item, path) => {
      const one = check.record(item, path);
      return { id: check.id(one.id, `${path}.id`), name: check.text(one.name, `${path}.name`) };
    }),
    provinces: check.dictionary(json[provinces], provinces, (v, path) => readShares(v, path, check, name)),
  };
}

function checkBelonging(campaign: Campaign, key: Belonging, check: Checker): void {
  const { list, provinces, name } = BELONGINGS[key];
  const known = new Set(campaign[list].map(({ id }) => id));
  campaign.factions.forEach((faction, i) => check.known(faction[key], known, `factions[${i}].${key}`, name));
  for (const [province, given] of Object.entries(campaign[provinces])) {
    if (typeof given === 'string') check.known(given, known, `${provinces}.${province}`, name);
    if (typeof given !== 'string') for (const id of Object.keys(given)) check.known(id, known, `${provinces}.${province}.${id}`, name);
  }
}

function readCampaign({ json, check }: Document): Campaign {
  const [cultures, religions] = [readBelonging({ json, check }, 'culture'), readBelonging({ json, check }, 'religion')];
  const calendar = json.calendar === undefined ? null : readCalendar(json.calendar, check);
  const campaign: Campaign = {
    map: check.text(json.map, 'map'), rules: check.text(json.rules, 'rules'), units: check.text(json.units, 'units'), symbols: check.text(json.symbols, 'symbols'),
    era: check.text(json.era, 'era'), defaultFaction: check.text(json.defaultFaction, 'defaultFaction'),
    factions: check.list(json.factions, 'factions', (item, path) => {
      const faction = check.record(item, path);
      return { id: check.id(faction.id, `${path}.id`), name: check.text(faction.name, `${path}.name`), color: check.color(faction.color, `${path}.color`), capital: check.text(faction.capital, `${path}.capital`), culture: json.cultures === undefined ? '' : check.text(faction.culture, `${path}.culture`), religion: json.religions === undefined ? '' : check.text(faction.religion, `${path}.religion`) };
    }),
    owners: check.dictionary(json.owners, 'owners', (v, path) => check.text(v, path)),
    buildings: check.dictionary(json.buildings, 'buildings', (v, path) => check.list(v, path, (item, at) => check.text(item, at))),
    population: check.dictionary(json.population, 'population', (v, path) => check.integer(v, path, 0, MAX_PEOPLE)),
    cultures: cultures.list, provinceCultures: cultures.provinces, religions: religions.list, provinceReligions: religions.provinces,
    regionColors: check.dictionary(json.regionColors, 'regionColors', (v, path) => check.color(v, path)),
    unownedName: json.unownedName === undefined ? 'Vô chủ' : check.text(json.unownedName, 'unownedName'),
    chieftains: readNewcomers(json.chieftains, 'chieftains', check), rebels: readNewcomers(json.rebels, 'rebels', check),
    calendar, unification: json.unification === undefined ? null : readUnification(json.unification, calendar, check),
    starts: json.starts === undefined ? null : readStarts(json.starts, check),
    stories: json.stories === undefined ? null : check.text(json.stories, 'stories'),
  };
  check.unique(campaign.factions, (f) => f.id, (i) => `factions[${i}].id`);
  campaign.factions.forEach(({ id }, i) => {
    if (id === FOUNDED) check.error(`factions[${i}].id`, `Mã "${FOUNDED}" dành cho nước do người chơi lập.`);
  });
  const factions = new Set(campaign.factions.map((f) => f.id));
  check.known(campaign.defaultFaction, factions, 'defaultFaction', 'phe');
  for (const key of BELONGING_KEYS) if (json[BELONGINGS[key].list] !== undefined) checkBelonging(campaign, key, check);
  for (const [province, owner] of Object.entries(campaign.owners)) check.known(owner, factions, `owners.${province}`, 'phe');
  for (const id of Object.keys(campaign.starts?.lords ?? {})) check.known(id, factions, `starts.lords.${id}`, 'phe');
  return campaign;
}

/** References from the campaign into the map, units and rules packs. */
function checkReferences(campaign: Campaign, map: MapPack | null, units: UnitsPack | null, balance: Balance | null, check: Checker): void {
  if (map) {
    const provinces = new Set(map.provinces.map((p) => p.id));
    campaign.factions.forEach((faction, i) => check.known(faction.capital, provinces, `factions[${i}].capital`, 'tỉnh'));
    for (const id of Object.keys(campaign.owners)) check.known(id, provinces, `owners.${id}`, 'tỉnh');
    for (const id of Object.keys(campaign.buildings)) check.known(id, provinces, `buildings.${id}`, 'tỉnh');
    for (const id of Object.keys(campaign.population)) check.known(id, provinces, `population.${id}`, 'tỉnh');
    for (const id of Object.keys(campaign.starts?.empty ?? {})) check.known(id, provinces, `starts.empty.${id}`, 'tỉnh');
    for (const key of BELONGING_KEYS) {
      const { list, provinces: field, name } = BELONGINGS[key];
      for (const id of Object.keys(campaign[field])) check.known(id, provinces, `${field}.${id}`, 'tỉnh');
      const without = campaign[list].length > 0 ? [...provinces].filter((id) => !Object.hasOwn(campaign[field], id)) : [];
      if (without.length > 0) check.error(field, `Thiếu ${name} của ${without.length} tỉnh: ${without.slice(0, LISTED_CODES).join(', ')}.`);
    }
    const empty = [...provinces].filter((id) => !Object.hasOwn(campaign.population, id));
    if (empty.length > 0) check.error('population', `Thiếu số dân của ${empty.length} tỉnh: ${empty.slice(0, LISTED_CODES).join(', ')}.`);
  }
  if (units) {
    const buildings = new Set(units.buildings.map((b) => b.id));
    for (const [id, list] of Object.entries(campaign.buildings)) list.forEach((building, i) => check.known(building, buildings, `buildings.${id}[${i}]`, 'công trình'));
    check.known(campaign.era, new Set(units.eras.map((era) => era.id)), 'era', 'thời kỳ');
  }
  if (!balance) return;
  for (const [id, list] of Object.entries(campaign.buildings)) {
    list.forEach((building, i) => {
      const needs = balance.construction[building]?.needs;
      if (needs && !list.includes(needs)) check.error(`buildings.${id}[${i}]`, `Công trình "${building}" cần có "${needs}" trong cùng tỉnh.`);
    });
  }
}

/** Images are optional: the map draws a "?" instead, so problems are only warnings. */
/** A building may have an image for the era of the campaign, which goes before the one for all eras. */
async function checkImages(loader: Loader, chain: PackEntry[], units: UnitsPack, era: string): Promise<void> {
  const names = [
    ...units.buildings.map(({ id }) => `buildings/${id}`),
    ...units.classes.flatMap((unit) => Object.keys(unit.eras).map((era) => `units/${unit.id}-${era}`)),
  ];
  await Promise.all(names.map(async (name) => {
    const files = name.startsWith('buildings/') ? [`${name}-${era}`, name] : [name];
    for (const [dir, file] of chain.flatMap((entry) => files.map((one) => [entry.dir, one] as const))) {
      const path = `${dir}/${file}.svg`;
      const svg = await loader.source.readText(path);
      if (svg === null) continue;
      const check = new Checker(dir, path, loader.issues);
      const tag = /<svg\b[^>]*>/i.exec(svg)?.[0];
      if (!tag) return check.warn('', 'File này không phải ảnh SVG. Bản đồ sẽ vẽ dấu "?" thay thế.');
      const hasSize = /\sviewBox\s*=/i.test(tag) || (/\swidth\s*=/i.test(tag) && /\sheight\s*=/i.test(tag));
      if (!hasSize) check.warn('', 'Thẻ <svg> cần có viewBox, nếu không hình có thể bị cắt hoặc quá nhỏ.');
      return;
    }
    const dir = chain[0]?.dir;
    if (dir) new Checker(dir, `${dir}/${name}.svg`, loader.issues).warn('', 'Thiếu ảnh này. Bản đồ sẽ vẽ dấu "?" thay thế.');
  }));
}

const FLAG_FILE = /^(.+)\.(svg|png|jpg|webp)$/i;

/** Flags are optional files named after the faction, as in flags/<faction>.svg. A campaign's own go before those of the one it extends. */
async function readFlags({ source, issues }: Loader, chain: PackEntry[], factions: Faction[]): Promise<Record<string, string>> {
  const known = new Set(factions.map(({ id }) => id));
  const flags: Record<string, string> = {};
  for (const { dir } of chain) {
    for (const file of (await source.list(`${dir}/flags`)).filter((name) => !name.startsWith('.')).sort()) {
      const path = `${dir}/flags/${file}`;
      const id = FLAG_FILE.exec(file)?.[1];
      if (id === undefined || !known.has(id)) {
        new Checker(dir, path, issues).warn('', 'Ảnh cờ phải là svg, png, jpg hoặc webp và mang mã của một phe trong chiến dịch. Ảnh này không được dùng.');
        continue;
      }
      flags[id] ??= path;
    }
  }
  return flags;
}

async function readMapFiles(loader: Loader, chain: PackEntry[]) {
  const mapDocument = await loader.document(chain, 'map.json');
  const map = mapDocument ? readMap(mapDocument) : null;
  const rasters = map && mapDocument ? await readRasters(loader, chain, map, mapDocument.check) : [];
  const outlinesDocument = await loader.document(chain, 'outlines.json');
  const outlines = map && outlinesDocument ? readOutlines(outlinesDocument, map) : null;
  return { map, rasters, outlines, hills: await readHills(loader, chain) };
}

async function readBalanceFile(loader: Loader, chain: PackEntry[]): Promise<Checked<Balance> | null> {
  const file = await loader.document(chain, 'balance.json');
  return file ? { value: readBalance(file), check: file.check } : null;
}

async function readUnitsFiles(loader: Loader, chain: PackEntry[], era = ''): Promise<UnitsPack | null> {
  const units = await loader.document(chain, 'units.json');
  const buildings = await loader.document(chain, 'buildings.json');
  return units && buildings ? readUnits(units, buildings, era) : null;
}

async function readSymbolsFiles(loader: Loader, chain: PackEntry[]): Promise<{ style: SymbolStyle | null; flagKit: FlagKit | null }> {
  const style = await loader.document(chain, 'style.json');
  const flags = await Promise.all(chain.map(({ dir }) => loader.source.readText(`${dir}/flags.json`)));
  // A kit for flags may be left out, so only one that is there is asked for.
  const kit = flags.some((text) => text !== null) ? await loader.document(chain, 'flags.json') : null;
  return { style: style && readStyle(style), flagKit: kit && readFlagKit(kit) };
}

const PICTURE_FOLDERS = ['backs', 'figures', 'scenes'] as const;
const PICTURE_FILE = /^(.+)\.(?:svg|png|jpg|webp)$/i;

/** "backs/village" -> the file of that picture. A pack's own go before those of the one it extends. */
async function readPictures({ source }: Loader, chain: PackEntry[]): Promise<Record<string, string>> {
  const pictures: Record<string, string> = {};
  for (const { dir } of chain) {
    for (const folder of PICTURE_FOLDERS) {
      for (const file of (await source.list(`${dir}/${folder}`)).sort()) {
        const name = PICTURE_FILE.exec(file)?.[1];
        if (name !== undefined) pictures[`${folder}/${name}`] ??= `${dir}/${folder}/${file}`;
      }
    }
  }
  return pictures;
}

async function readStoryFiles(loader: Loader, chain: PackEntry[]): Promise<{ value: StoryPack; checks: { stories: Checker; heroes: Checker } } | null> {
  const stories = await loader.document(chain, 'stories.json');
  const heroes = await loader.document(chain, 'heroes.json');
  if (!stories || !heroes) return null;
  const value = { ...readStories(stories.json, stories.check), ...readHeroes(heroes.json, heroes.check), pictures: await readPictures(loader, chain) };
  checkPictures(value, value.pictures, stories.check);
  return { value, checks: { stories: stories.check, heroes: heroes.check } };
}

const READERS = { maps: readMapFiles, rules: readBalanceFile, units: readUnitsFiles, symbols: readSymbolsFiles, stories: readStoryFiles };

/** Checks one pack on its own, for packs that no campaign uses yet. */
export async function checkPack(source: PackSource, catalog: Catalog, type: keyof typeof READERS, id: string): Promise<PackIssue[]> {
  const loader = new Loader(source, catalog);
  await READERS[type](loader, loader.chain(type, id));
  return loader.issues;
}

/** Reads one campaign and all packs it uses. `bundle` is null when any error was found. */
export async function loadBundle(source: PackSource, catalog: Catalog, campaignId: string): Promise<{ bundle: Bundle | null; issues: PackIssue[] }> {
  const loader = new Loader(source, catalog);
  const { issues } = loader;
  const fail = () => ({ bundle: null, issues });

  const entry = catalog.packs.campaigns.get(campaignId);
  if (!entry) {
    new Checker(campaignId, 'campaigns', issues).error('', `Không có chiến dịch "${campaignId}".`);
    return fail();
  }
  const campaignChain = loader.chain('campaigns', campaignId);
  const campaignDocument = await loader.document(campaignChain, 'campaign.json');
  if (!campaignDocument) return fail();
  const campaign = readCampaign(campaignDocument);

  const chainOf = (type: PackType, field: 'map' | 'rules' | 'units' | 'symbols' | 'stories'): PackEntry[] => {
    const chain = loader.chain(type, campaign[field] ?? '');
    if (campaign[field] && chain.length === 0) campaignDocument.check.error(field, `Không có gói "${campaign[field]}" dùng được trong packs/${type}.`);
    return chain;
  };
  const mapChain = chainOf('maps', 'map');
  const rulesChain = chainOf('rules', 'rules');
  const unitsChain = chainOf('units', 'units');
  const symbolsChain = chainOf('symbols', 'symbols');

  const { map, rasters, outlines, hills } = await readMapFiles(loader, mapChain);
  const balance = await readBalanceFile(loader, rulesChain);
  const units = await readUnitsFiles(loader, unitsChain, campaign.era);
  const { style, flagKit } = await readSymbolsFiles(loader, symbolsChain);
  const storiesChain = campaign.stories === null ? [] : chainOf('stories', 'stories');
  const stories = storiesChain.length > 0 ? await readStoryFiles(loader, storiesChain) : null;
  if (units) await checkImages(loader, symbolsChain, units, campaign.era);
  const flags = await readFlags(loader, campaignChain, campaign.factions);
  if (balance && units) checkBalanceCodes(balance, units);
  if (balance && stories) checkStoryCodes(stories.value, new Set(Object.keys(balance.value.boons)), new Set(campaign.factions.map(({ id }) => id)), stories.checks);
  checkReferences(campaign, map, units, balance?.value ?? null, campaignDocument.check);

  if (issues.some((issue) => issue.level === 'error')) return fail();
  const dirs = (chain: PackEntry[]) => chain.map((pack) => pack.dir);
  if (!map || !outlines || !balance || !units || !style) return fail();
  return { bundle: { manifest: entry.manifest, campaign, map, outlines, hills, rasters, balance: balance.value, units, style, stories: stories?.value ?? null, flags, flagKit, symbolsDirs: dirs(symbolsChain), rulesDirs: dirs(rulesChain) }, issues };
}
