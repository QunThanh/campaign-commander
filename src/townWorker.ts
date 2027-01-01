import type { Point, Terrain } from './core/packs/types.ts';
import { planInput } from './render/town/job.ts';
import { makeHeight, type Height, type LandInput } from './render/town/land.ts';
import { planTown, type TownPlan } from './render/town/plan.ts';
import { townSpot, type TownSpot } from './render/town/spot.ts';

/** What the land is made of. It comes once, without the images of the campaign. */
export interface TownLand extends Omit<LandInput, 'towns'> { provinces: { id: string; terrain: Terrain; x: number; y: number; rings: Point[][] }[] }
export type ToTownWorker = { type: 'start'; land: TownLand } | { type: 'plan'; id: number; province: number; harbour: Point | null; hasFarm: boolean };
export type FromTownWorker = { id: number; plan: TownPlan } | { id: number; error: string };

interface Scope { onmessage: ((event: { data: ToTownWorker }) => void) | null; postMessage(message: FromTownWorker): void }
const scope = globalThis as unknown as Scope;
let map: { land: TownLand; spots: TownSpot[]; height: Height } | null = null;

function start(land: TownLand): void {
  const spots = land.provinces.map(({ rings, x, y }) => townSpot(rings, [x, y]));
  const towns = land.provinces.flatMap(({ id, terrain }, i) => { const spot = spots[i]; return spot ? [{ id, terrain, spot }] : []; });
  map = { land, spots, height: makeHeight({ ...land, towns }) };
}

function plan(province: number, harbour: Point | null, hasFarm: boolean): TownPlan {
  const [one, spot] = [map?.land.provinces[province], map?.spots[province]];
  if (!map || !one || !spot) throw new Error(`no province ${province}`);
  return planTown(planInput(map.land.rivers, map.height, { id: one.id, spot, rings: one.rings, harbour, hasFarm }));
}

scope.onmessage = ({ data }) => {
  if (data.type === 'start') return start(data.land);
  const { id, province, harbour, hasFarm } = data;
  try {
    scope.postMessage({ id, plan: plan(province, harbour, hasFarm) });
  } catch (cause) {
    scope.postMessage({ id, error: String(cause) });
  }
};
