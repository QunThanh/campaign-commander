import { applyBoons } from './boons.ts';
import { mainCulture, mixCultures } from './cultures.ts';
import { FOUNDED, landProblem, nameProblem, tidyName, type NewCountry } from './founding.ts';
import { withNeeds, type Balance, type Difficulty } from './packs/types.ts';
import { random, randomIndex, shuffled } from './random.ts';
import type { World } from './rules.ts';
import { FULL_WALL, type Faction, type GameState } from './state.ts';
import type { Choice } from './story.ts';

/**
 * `boons` are advantages of the player, ids of the balance, and `story` the choices that gave them. With `founding` the player is a
 * country of their own, and `player` is ignored.
 */
export interface StartOptions { player: string; difficulty: Difficulty; seed: number; boons?: readonly string[]; story?: readonly Choice[]; founding?: NewCountry }

/** Connected groups of unowned provinces, the seat first, until chieftains hold their share of the unowned land. */
function chieftainLands({ bundle, graph }: World, s: GameState): number[][] {
  const { minProvinces, maxProvinces, share } = bundle.balance.chieftains;
  const free = new Set(s.owner.flatMap((owner, province) => (owner === 0 ? [province] : [])));
  const goal = free.size * share;
  const lands: number[][] = [];
  let taken = 0;
  for (const seat of shuffled(s, [...free])) {
    if (taken >= goal) break;
    if (!free.has(seat)) continue;
    const size = minProvinces + Math.floor(random(s) * (maxProvinces - minProvinces + 1));
    const land = [seat];
    while (land.length < size) {
      const edge = [...new Set(land.flatMap((province) => graph.neighbours[province] ?? []))].filter((province) => free.has(province) && !land.includes(province));
      const next = edge[randomIndex(s, edge.length)];
      if (next === undefined) break;
      land.push(next);
    }
    if (land.length < minProvinces) continue;
    for (const province of land) free.delete(province);
    lands.push(land);
    taken += land.length;
  }
  return lands;
}

function placeChieftains(w: World, s: GameState): void {
  const { chieftains } = w.bundle.campaign;
  if (!chieftains) return;
  const { balance } = w.bundle;
  const seatBuildings = [balance.buildings.wall, balance.buildings.barracks].flatMap((building) => withNeeds(balance, building));
  chieftainLands(w, s).forEach((land, i) => {
    const seat = land[0] as number;
    const province = w.bundle.map.provinces[seat];
    s.factions.push({
      id: `chieftain-${province?.id ?? seat}`, name: chieftains.name.replace('{province}', () => province?.name ?? ''),
      color: chieftains.colors[i % chieftains.colors.length] ?? '#cccccc', kind: 'chieftain', capital: seat, alive: true,
      culture: mainCulture(w.bundle.campaign.provinceCultures[province?.id ?? '']), money: 0, tickets: 0, taxLevel: 'normal', taxed: { level: 'normal', turns: balance.economy.taxTurns }, isRebel: false, lord: null, sworn: 0, restless: 0, debt: 0, isSinking: false, tyranny: 0,
    });
    for (const at of land) s.owner[at] = s.factions.length;
    s.buildings[seat] = [...new Set([...(s.buildings[seat] ?? []), ...seatBuildings])];
  });
}

/** What every lord begins with. */
const freshLord = ({ economy, tickets }: Balance): Omit<Faction, 'id' | 'name' | 'color' | 'kind' | 'capital' | 'alive' | 'culture'> => (
  { money: economy.startMoney, tickets: tickets.start, taxLevel: 'normal', taxed: { level: 'normal', turns: economy.taxTurns }, isRebel: false, lord: null, sworn: 0, restless: 0, debt: 0, isSinking: false, tyranny: 0 }
);

/** Lords as the campaign lists them. One without land is out from the start; one with a lost capital moves to its first province. */
function lordsOf({ bundle: { campaign, map, balance } }: World, owner: number[]): Faction[] {
  return campaign.factions.map((faction, i) => {
    const capital = map.provinces.findIndex((province) => province.id === faction.capital);
    const first = owner.indexOf(i + 1);
    return { id: faction.id, name: faction.name, color: faction.color, kind: 'major', capital: owner[capital] === i + 1 ? capital : Math.max(first, 0), alive: first >= 0, culture: faction.culture, ...freshLord(balance) };
  });
}

/** Owner of every province on the first day, numbered as in GameState. */
function startingOwners({ bundle: { campaign, map } }: World): number[] {
  const factionIndex = new Map(campaign.factions.map((faction, i) => [faction.id, i]));
  return map.provinces.map((province) => (factionIndex.get(campaign.owners[province.id] ?? '') ?? -1) + 1);
}

/** Lords the player can choose from: those with land. `provinces` counts it, `capital` is a province index. */
export function playableLords(world: World): { id: string; name: string; color: string; capital: number; provinces: number }[] {
  const owner = startingOwners(world);
  return lordsOf(world, owner).flatMap(({ id, name, color, capital, alive }, i) =>
    (alive ? [{ id, name, color, capital, provinces: owner.filter((one) => one === i + 1).length }] : []));
}

function playerIndex({ bundle: { campaign } }: World, factions: Faction[], wanted: string): number {
  const playable = (id: string) => factions.findIndex((faction) => faction.id === id && faction.alive);
  return [playable(wanted), playable(campaign.defaultFaction), factions.findIndex((faction) => faction.alive)].find((i) => i >= 0) ?? 0;
}

/** Puts the new country among the lords, in the place of one of them or after them all, and returns its index. */
function found({ bundle: { campaign, map, balance } }: World, s: Pick<GameState, 'factions' | 'owner' | 'people' | 'buildings'>, { name, king, color, flag, replaces, land }: NewCountry): number {
  const own = { id: FOUNDED, name: tidyName(name), color, king: tidyName(king), flag: { ...flag } };
  const old = s.factions.findIndex(({ id }) => id === replaces);
  const before = s.factions[old];
  if (before) {
    s.factions[old] = { ...before, ...own };
    return old;
  }
  const places = land.map((id) => map.provinces.findIndex((province) => province.id === id));
  const capital = places[0] ?? 0;
  s.factions.push({ ...own, kind: 'major', ...freshLord(balance), capital, alive: true, culture: mainCulture(campaign.provinceCultures[land[0] ?? '']) });
  for (const place of places) s.owner[place] = s.factions.length;
  s.people[capital] = Math.max(s.people[capital] ?? 0, balance.founding?.people ?? 0);
  s.buildings[capital] = [...new Set([...(s.buildings[capital] ?? []), ...(balance.founding?.buildings ?? [])])];
  return s.factions.length - 1;
}

/** Throws when a country cannot be founded: whoever asks has to look first. */
function checkFounding(w: World, founding: NewCountry): void {
  const problem = landProblem(w, founding) ?? nameProblem(w, founding.name, founding.replaces) ?? nameProblem(w, founding.king, founding.replaces);
  if (problem) throw new Error(`This country cannot be founded: ${problem}`);
}

/** A new game. The bundle is only read. */
export function startGame(world: World, options: StartOptions): GameState {
  const { map, campaign, balance } = world.bundle;
  const { founding } = options;
  if (founding) checkFounding(world, founding);
  const owner = startingOwners(world);
  const factions = lordsOf(world, owner);
  const people = map.provinces.map(({ id }) => campaign.population[id] ?? 0);
  const buildings = map.provinces.map((province) => [...(campaign.buildings[province.id] ?? [])]);
  const player = founding ? found(world, { factions, owner, people, buildings }, founding) : playerIndex(world, factions, options.player);
  const each = <T>(value: T): T[] => owner.map(() => value);
  const s: GameState = {
    turn: 1, random: options.seed >>> 0, difficulty: options.difficulty, player, factions,
    owner, occupier: each(0), buildings,
    wall: each(0), repairing: each(false), autoRepair: false, militiaLost: each(0), works: each(null), stability: each(100), assimilation: each(null), scars: each(0), garrison: each(0), people, peak: [...people], cultures: [], corps: [], nextCorpsId: 1, wars: [], alliances: [], opinions: {}, efforts: [], annexations: [], consents: [], ballots: [], pledges: each(null), truces: [], refusals: [],
    peaceOffers: [], calls: [], parleys: [], renewals: [], allianceAsked: {}, outcome: null, boons: (options.boons ?? []).filter((id) => Object.hasOwn(balance.boons, id)), story: [...(options.story ?? [])], history: { since: 1, first: [], changes: [] },
  };
  placeChieftains(world, s);
  s.history.first = [...s.owner];
  const garrison = world.rules.setup.garrison(world, s.difficulty);
  s.garrison = s.owner.map((holder) => (holder === 0 ? garrison : 0));
  s.wall = s.buildings.map((list) => (list.includes(balance.buildings.wall) ? FULL_WALL : 0));
  s.corps = world.rules.setup.startingCorps(world, s);
  s.nextCorpsId = s.corps.reduce((highest, corps) => Math.max(highest, corps.id), 0) + 1;
  applyBoons(world, s);
  world.rules.ai.orders(world, s);
  // Last, so that everything else stays the same for the same seed.
  s.cultures = mixCultures(world, s);
  return s;
}
