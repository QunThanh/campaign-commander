import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { importMockup } from '../helpers/imported.ts';

const packs = importMockup();
const filesIn = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file)).map((file) => path.join(dir, file));
const json = (file: string) => JSON.parse(readFileSync(path.join(packs, file), 'utf8'));
const literalsIn = (code: string): string[] =>
  [...code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`|>([^<>{}]+)</g)].map((m) => (m[1] ?? m[2] ?? m[3] ?? m[4] ?? '').trim());

test('no province, faction, building or map from packs/ is named in the code', () => {
  const map = json('maps/bac-bo/map.json');
  const campaign = json('campaigns/loan-12-su-quan/campaign.json');
  const { buildings } = json('units/sau-thoi-ky/buildings.json');
  const { classes, eras } = json('units/sau-thoi-ky/units.json');
  const places: { id: string; name: string }[] = [...map.provinces, ...map.seas, ...map.regions, ...campaign.factions];
  const things: { id: string; name: string }[] = [...buildings, ...classes, ...eras];
  const ids = new Set([...places, ...things].map((item) => item.id).concat('bac-bo', 'co-ban', 'sau-thoi-ky', 'ban-do-tac-chien', 'loan-12-su-quan'));

  const found = [...filesIn('src'), ...filesIn('electron')].flatMap((file) =>
    literalsIn(readFileSync(file, 'utf8'))
      .filter((text) => ids.has(text) || places.some(({ name }) => text.includes(name)) || things.some(({ name }) => text === name) || text.includes(campaign.unownedName))
      .map((text) => `${file}: ${text}`));
  expect(found).toEqual([]);
});

test('src/core does not depend on React, Electron, Node or the DOM', () => {
  const offending = filesIn('src/core').filter((file) => {
    const code = readFileSync(file, 'utf8');
    return /from '(react|electron|node:|\.\.\/(\.\.\/)?(ui|render)\/)/.test(code) || /\b(document|window|localStorage)\./.test(code);
  });
  expect(offending).toEqual([]);
});

const withoutComments = (code: string): string => code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

test('turns can be repeated: the core and the rules never use the clock or their own dice', () => {
  const offending = [...filesIn('src/core'), ...filesIn('packs/rules')].filter((file) => /\bMath\.random\b|\bDate\b|\bperformance\b/.test(withoutComments(readFileSync(file, 'utf8'))));
  expect(offending).toEqual([]);
  expect(filesIn('packs/rules').length).toBeGreaterThan(0);
});

test('src/core does not import from packs/', () => {
  expect(filesIn('src/core').filter((file) => /(from|import\()\s*['"][^'"]*packs\/(rules|maps|campaigns|units|symbols)/.test(readFileSync(file, 'utf8')))).toEqual([]);
});

test('what the player reads in the interface is written in words.ts', () => {
  // Loading a font takes sample letters, which nobody reads.
  const isVietnamese = (line: string) => /[À-ỹ]/.test(line) && !line.includes('document.fonts.load(');
  const found = [...filesIn('src/ui'), ...filesIn('electron')].filter((file) => !file.endsWith('words.ts'))
    .flatMap((file) => withoutComments(readFileSync(file, 'utf8')).split('\n').filter(isVietnamese).map((line) => `${file}: ${line.trim()}`));
  expect(found).toEqual([]);
});
