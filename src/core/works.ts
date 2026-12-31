import type { Turn } from './battle.ts';
import { cutOf } from './boons.ts';
import { isHome } from './recruit.ts';
import type { World } from './rules.ts';
import { FULL_WALL, holderOf, type GameState, type Work } from './state.ts';

/** Why nothing can be built or cancelled, in the order the reasons are looked at. */
export type WorkProblem = 'notYours' | 'notBuildable' | 'alreadyBuilt' | 'busyBuilding' | 'needsBuilding' | 'noMoney' | 'notBuilding';

/** Some buildings need the sea. */
export const canStand = ({ bundle, graph }: World, province: number, building: string): boolean =>
  !bundle.balance.construction[building]?.coast || (graph.coasts[province] ?? []).length > 0;

/** Whether a country owns land at the sea. */
export const hasCoast = ({ graph }: World, s: GameState, faction: number): boolean =>
  graph.coasts.some((zones, province) => zones.length > 0 && s.owner[province] === faction + 1);

function isBuildable(w: World, s: GameState, faction: number, province: number, building: string): boolean {
  if (holderOf(s, province) !== faction + 1) return false;
  const { buildable, buildableOccupied } = w.bundle.balance;
  return (isHome(s, faction, province) ? buildable : buildableOccupied).includes(building) && canStand(w, province, building);
}

/** What a country may build in a province, whether or not it stands there already. */
export function buildableAt(w: World, s: GameState, faction: number, province: number): string[] {
  const { buildable, buildableOccupied } = w.bundle.balance;
  return [...new Set([...buildable, ...buildableOccupied])].filter((building) => isBuildable(w, s, faction, province, building));
}

/** Keeps an inexact product from costing one more coin. */
const ALMOST = 1e-6;
/** What a country pays for a building: the only way to ask for a price. */
export const buildPrice = (w: World, s: GameState, faction: number, building: string): number =>
  Math.max(0, Math.ceil((w.bundle.balance.construction[building]?.price ?? 0) * cutOf(w, s, faction, 'build', building) - ALMOST));

/** Why a country cannot build something in a province, or null. */
export function buildProblem(w: World, s: GameState, faction: number, province: number, building: string): WorkProblem | null {
  const present = s.buildings[province];
  const country = s.factions[faction];
  if (!present || !country || holderOf(s, province) !== faction + 1) return 'notYours';
  const plan = w.bundle.balance.construction[building];
  if (!plan || !isBuildable(w, s, faction, province, building)) return 'notBuildable';
  if (present.includes(building)) return 'alreadyBuilt';
  if (s.works[province]) return 'busyBuilding';
  if (plan.needs !== null && !present.includes(plan.needs)) return 'needsBuilding';
  return buildPrice(w, s, faction, building) > country.money ? 'noMoney' : null;
}

/** Pays for a building and begins it when nothing stands in the way. The computer builds with it as well. */
export function construct(w: World, s: GameState, faction: number, province: number, building: string): WorkProblem | null {
  const problem = buildProblem(w, s, faction, province, building);
  const [country, plan] = [s.factions[faction], w.bundle.balance.construction[building]];
  if (problem || !country || !plan) return problem;
  const price = buildPrice(w, s, faction, building);
  country.money -= price;
  s.works[province] = { building, left: plan.turns, turns: plan.turns, paid: price };
  return null;
}

/** What comes back when a work is cancelled now: the part of the price for the turns not done. */
export const refundOf = ({ paid, left, turns }: Work): number => Math.floor((paid * left) / turns);

export function cancelWork(s: GameState, faction: number, province: number): WorkProblem | null {
  const country = s.factions[faction];
  if (!country || holderOf(s, province) !== faction + 1) return 'notYours';
  const work = s.works[province];
  if (!work) return 'notBuilding';
  country.money += refundOf(work);
  s.works[province] = null;
  return null;
}

/** The provinces of a country that may have a building and do not, those with most people first. In some it may be on its way. */
export function lacking(w: World, s: GameState, faction: number, building: string): number[] {
  const sites = s.owner.flatMap((_, province) => (isBuildable(w, s, faction, province, building) && !s.buildings[province]?.includes(building) ? [province] : []));
  return sites.sort((a, b) => (s.people[b] ?? 0) - (s.people[a] ?? 0) || a - b);
}

/** Those where nothing but money could stand in the way. */
const sitesFor = (w: World, s: GameState, faction: number, building: string): number[] =>
  lacking(w, s, faction, building).filter((province) => [null, 'noMoney'].includes(buildProblem(w, s, faction, province, building)));

/** Where building everywhere would build now: most people first, until the money ends. */
export function buildEverywhere(w: World, s: GameState, faction: number, building: string): { provinces: number[]; cost: number } {
  const price = buildPrice(w, s, faction, building);
  const sites = sitesFor(w, s, faction, building);
  const provinces = price > 0 ? sites.slice(0, Math.floor(Math.max(0, s.factions[faction]?.money ?? 0) / price)) : sites;
  return { provinces, cost: provinces.length * price };
}

export function buildAll(w: World, s: GameState, faction: number, building: string): WorkProblem | null {
  const { provinces } = buildEverywhere(w, s, faction, building);
  if (provinces.length === 0) return sitesFor(w, s, faction, building).length > 0 ? 'noMoney' : 'notBuildable';
  for (const province of provinces) construct(w, s, faction, province, building);
  return null;
}

/** What the next turn of repairs puts up again and what it costs: the same part of the price of a new wall. Chieftains have no money and pay nothing. */
export function repairStep(w: World, s: GameState, province: number): { points: number; cost: number } {
  const { buildings, combat } = w.bundle.balance;
  const holder = holderOf(s, province) - 1;
  const points = Math.min(combat.wallRepair, FULL_WALL - (s.wall[province] ?? 0));
  if (s.factions[holder]?.kind !== 'major') return { points, cost: 0 };
  return { points, cost: Math.ceil((buildPrice(w, s, holder, buildings.wall) * points) / FULL_WALL - ALMOST) };
}

const isFallen = (w: World, s: GameState, province: number): boolean => s.buildings[province]?.includes(w.bundle.balance.buildings.wall) === true && (s.wall[province] ?? 0) <= 0;

/** Whether somebody wants the wall of a province put up again. The player decides about each, everybody else always wants it. */
export const needsRepair = (w: World, s: GameState, province: number): boolean =>
  (s.wall[province] ?? 0) < FULL_WALL && (s.repairing[province] === true || holderOf(s, province) !== s.player + 1) && s.buildings[province]?.includes(w.bundle.balance.buildings.wall) === true;

/** What the next turn of repairs costs a country that has so much money: a wall it cannot pay for is left out. */
export function repairsWithin(w: World, s: GameState, faction: number, money: number): number {
  return s.owner.reduce((paid, _, province) => {
    if (holderOf(s, province) !== faction + 1 || !needsRepair(w, s, province)) return paid;
    const { cost } = repairStep(w, s, province);
    return paid + cost <= money ? paid + cost : paid;
  }, 0);
}

const repairIfWanted = (s: GameState, province: number): void => {
  if (s.autoRepair && holderOf(s, province) === s.player + 1) s.repairing[province] = true;
};

/** To be called when a wall has come down: the player may want it put up again without asking, and engines that fire at it wait. */
export function wallFell(s: GameState, province: number): void {
  repairIfWanted(s, province);
  for (const corps of s.corps) if (corps.order?.type === 'bombard' && corps.order.to === province) corps.order = { type: 'bombard', to: province, waits: true };
}

/** Switched on, it begins with the walls that are down already. */
export function setAutoRepair(w: World, s: GameState, isOn: boolean): void {
  s.autoRepair = isOn;
  s.owner.forEach((_, province) => {
    if (isFallen(w, s, province)) repairIfWanted(s, province);
  });
}

/** One more turn on everything that is being built, except where there was an attack. */
export function advanceWorks({ w, s, events, assaulted }: Turn): void {
  s.works.forEach((work, province) => {
    if (!work || assaulted.has(province)) return;
    work.left--;
    if (work.left > 0) return;
    const { building } = work;
    s.works[province] = null;
    if (!s.buildings[province]?.includes(building)) s.buildings[province]?.push(building);
    events.push({ type: 'built', province, building, by: holderOf(s, province) - 1 });
    if (building !== w.bundle.balance.buildings.wall) return;
    // It has been worked on for long enough to stand in full.
    s.wall[province] = FULL_WALL;
    s.repairing[province] = false;
  });
}
