import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { RuleModules } from '../../src/core/rules.ts';

/** The same registry as src/ruleModules.ts, for tools that run in Node. */
export async function loadRuleModules(packsDir: string): Promise<RuleModules> {
  const root = path.join(packsDir, 'rules');
  const files = (await readdir(root, { recursive: true })).filter((file) => /^[^/\\]+[/\\][^/\\]+\.ts$/.test(file));
  const entries = files.map(async (file) => {
    const module = (await import(pathToFileURL(path.join(root, file)).href)) as { default?: unknown };
    return [`rules/${file.replaceAll('\\', '/').replace(/\.ts$/, '')}`, module.default] as const;
  });
  return Object.fromEntries(await Promise.all(entries));
}
