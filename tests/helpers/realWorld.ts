import { fsSource } from '../../electron/packFiles.ts';
import { buildGraph } from '../../src/core/graph.ts';
import { loadBundle } from '../../src/core/packs/bundle.ts';
import { loadCatalog } from '../../src/core/packs/catalog.ts';
import type { World } from '../../src/core/rules.ts';
import { importMockup } from './imported.ts';
import { shippedRules } from './world.ts';

export const LUOC_DO = 'loan-12-su-quan';
export const SU_CHEP = 'loan-12-su-quan-su-chep';

/** Both campaigns, freshly imported from the mockup, with the rules shipped in packs/. */
export async function realWorlds(): Promise<Record<string, World>> {
  const source = fsSource(importMockup());
  const catalog = await loadCatalog(source);
  const worlds: Record<string, World> = {};
  for (const id of [LUOC_DO, SU_CHEP]) {
    const { bundle } = await loadBundle(source, catalog, id);
    if (bundle) worlds[id] = { bundle, graph: buildGraph(bundle.map), rules: shippedRules() };
  }
  return worlds;
}

/** The same world as it was before there was a sea: no zones, and no ports to begin with. */
export function landOnly(w: World): World {
  const bundle = structuredClone(w.bundle);
  bundle.map.seas = [];
  bundle.map.seaLinks = [];
  bundle.map.tiles = bundle.map.tiles.filter(({ layer }) => layer !== 'seas');
  const { port } = bundle.balance.buildings;
  for (const [id, list] of Object.entries(bundle.campaign.buildings)) bundle.campaign.buildings[id] = list.filter((building) => building !== port);
  return { ...w, bundle, graph: buildGraph(bundle.map) };
}
