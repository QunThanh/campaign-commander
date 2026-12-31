import path from 'node:path';
import { fsSource } from '../../electron/packFiles.ts';
import { buildGraph } from '../../src/core/graph.ts';
import { loadBundle } from '../../src/core/packs/bundle.ts';
import { loadCatalog } from '../../src/core/packs/catalog.ts';
import { resolveRules, type World } from '../../src/core/rules.ts';
import { loadRuleModules } from '../../tools/lib/ruleModules.ts';

/** The first campaign of the menu, loaded in Node, to work out what the app should show. */
export async function firstWorld(dir = process.env.IMPORTED_PACKS ?? ''): Promise<World> {
  const source = fsSource(dir);
  const catalog = await loadCatalog(source);
  const [id = ''] = catalog.packs.campaigns.keys();
  const { bundle } = await loadBundle(source, catalog, id);
  const { rules } = resolveRules(bundle?.rulesDirs ?? [], await loadRuleModules(path.resolve('packs')));
  if (!bundle || !rules) throw new Error('the first campaign cannot be played');
  return { bundle, graph: buildGraph(bundle.map), rules };
}
