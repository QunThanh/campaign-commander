import { buildGraph } from '../core/graph.ts';
import { loadBundle } from '../core/packs/bundle.ts';
import type { PackSource } from '../core/packs/source.ts';
import type { Catalog, PackIssue } from '../core/packs/types.ts';
import { resolveRules, type World } from '../core/rules.ts';
import { ruleModules } from '../ruleModules.ts';

/** Everything a campaign needs to be played. Without a usable set of rules it cannot be opened either. */
export async function loadWorld(source: PackSource, catalog: Catalog, id: string): Promise<{ world: World | null; issues: PackIssue[] }> {
  const { bundle, issues } = await loadBundle(source, catalog, id);
  if (!bundle) return { world: null, issues };
  const found = resolveRules(bundle.rulesDirs, ruleModules);
  if (!found.rules) return { world: null, issues: [...issues, ...found.issues] };
  return { world: { bundle, graph: buildGraph(bundle.map), rules: found.rules }, issues };
}
