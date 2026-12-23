import type { RuleModules } from './core/rules.ts';

const files = import.meta.glob('../packs/rules/*/*.ts', { eager: true, import: 'default' });

/** Rule code of every pack, compiled into the app. This is the only file in src/ that sees packs/. */
export const ruleModules: RuleModules = Object.fromEntries(
  Object.entries(files).map(([file, content]) => [file.replace(/^\.\.\/packs\//, '').replace(/\.ts$/, ''), content]),
);
