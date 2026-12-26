// Validates every pack and campaign. Usage: npm run check:packs
import path from 'node:path';
import { fsSource } from '../electron/packFiles.ts';
import { checkPack, loadBundle } from '../src/core/packs/bundle.ts';
import { loadCatalog } from '../src/core/packs/catalog.ts';
import { resolveRules } from '../src/core/rules.ts';
import { loadRuleModules } from './lib/ruleModules.ts';

const source = fsSource(path.resolve(process.argv[2] ?? 'packs'));
const catalog = await loadCatalog(source);
const issues = [...catalog.issues];
// Packs that no campaign uses yet are checked too.
for (const type of ['maps', 'rules', 'units', 'symbols', 'stories'] as const) {
  for (const id of catalog.packs[type].keys()) issues.push(...(await checkPack(source, catalog, type, id)));
}
// The app compiles rule code in, so it always comes from this repository, whichever folder is checked.
const modules = await loadRuleModules(path.resolve(import.meta.dirname, '../packs'));
for (const id of catalog.packs.campaigns.keys()) {
  const { bundle, issues: found } = await loadBundle(source, catalog, id);
  issues.push(...found, ...(bundle ? resolveRules(bundle.rulesDirs, modules).issues : []));
}

// Campaigns share packs, so the same issue can be found more than once.
const lines = new Set(issues.map((i) => `${i.level === 'error' ? 'LỖI' : 'CẢNH BÁO'}  ${i.file}${i.path ? ` → ${i.path}` : ''}\n    ${i.message}`));
for (const line of lines) console.log(line);
const errors = [...lines].filter((line) => line.startsWith('LỖI')).length;
console.log(`${catalog.packs.campaigns.size} chiến dịch: ${errors} lỗi, ${lines.size - errors} cảnh báo`);
if (errors > 0 || catalog.packs.campaigns.size === 0) process.exitCode = 1;
