import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { RULE_FILES, RULE_FUNCTIONS, resolveRules, type RuleModules } from '../../src/core/rules.ts';
import { ruleModules } from '../../src/ruleModules.ts';
import { loadRuleModules } from '../../tools/lib/ruleModules.ts';
import { importMockup } from '../helpers/imported.ts';

const moduleOf = (file: (typeof RULE_FILES)[number]) => Object.fromEntries(RULE_FUNCTIONS[file].map((name) => [name, () => 0]));
const parent = (): RuleModules => Object.fromEntries(RULE_FILES.map((file) => [`rules/cha/${file}`, moduleOf(file)]));

test('a child pack replaces single rule files and keeps the others of its parent', () => {
  const own = moduleOf('combat');
  const modules: RuleModules = { ...parent(), 'rules/con/combat': own };
  const { rules, issues } = resolveRules(['rules/con', 'rules/cha'], modules);
  expect(issues).toEqual([]);
  expect(rules?.combat).toBe(own);
  for (const file of RULE_FILES.slice(1)) expect(rules?.[file]).toBe(modules[`rules/cha/${file}`]);
});

test('a file missing from the whole chain is reported in the pack itself', () => {
  const { ['rules/cha/ai']: _removed, ...modules } = parent();
  const { rules, issues } = resolveRules(['rules/con', 'rules/cha'], modules);
  expect(rules).toBeNull();
  expect(issues).toMatchObject([{ pack: 'rules/con', file: 'packs/rules/con/ai.ts', level: 'error' }]);
});

test('a rule file without one of its functions is reported by name', () => {
  const { sees: _removed, ...vision } = moduleOf('vision');
  const { rules, issues } = resolveRules(['rules/cha'], { ...parent(), 'rules/cha/vision': vision });
  expect(rules).toBeNull();
  expect(issues).toMatchObject([{ file: 'packs/rules/cha/vision.ts', path: 'sees' }]);
  expect(resolveRules(['rules/cha'], { ...parent(), 'rules/cha/vision': undefined }).rules).toBeNull();
});

test('the app and Node see the same rule files, and the shipped pack is complete', async () => {
  const inNode = await loadRuleModules(path.resolve('packs'));
  expect(Object.keys(ruleModules).sort()).toEqual(Object.keys(inNode).sort());
  expect(Object.keys(ruleModules)).toEqual(expect.arrayContaining(RULE_FILES.map((file) => `rules/co-ban/${file}`)));
  expect(resolveRules(['rules/co-ban'], ruleModules).issues).toEqual([]);
  expect(resolveRules(['rules/co-ban'], inNode).issues).toEqual([]);
});

const checkPacks = (dir: string): { code: number; text: string } => {
  try {
    return { code: 0, text: execFileSync(process.execPath, ['tools/checkPacks.ts', dir], { encoding: 'utf8' }) };
  } catch (cause) {
    const { status, stdout } = cause as { status: number; stdout: string };
    return { code: status, text: stdout };
  }
};

// Starts two Node processes, which takes seconds on a busy computer.
test('check:packs reports missing and mistyped numbers', () => {
  const dir = importMockup();
  expect(checkPacks(dir).code).toBe(0);
  const file = path.join(dir, 'rules/co-ban/balance.json');
  const balance = JSON.parse(readFileSync(file, 'utf8'));
  delete balance.combat.luck;
  balance.peace.demandAt = '80%';
  writeFileSync(file, JSON.stringify(balance));
  const { code, text } = checkPacks(dir);
  expect(code).toBe(1);
  expect(text).toContain('packs/rules/co-ban/balance.json → combat.luck');
  expect(text).toContain('packs/rules/co-ban/balance.json → peace.demandAt');
}, 30_000);
