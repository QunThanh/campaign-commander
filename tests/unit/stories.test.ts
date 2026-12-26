import { expect, test } from 'vitest';
import { checkPack, loadBundle } from '../../src/core/packs/bundle.ts';
import { loadCatalog } from '../../src/core/packs/catalog.ts';
import { editJson, memorySource, tinyPacks, type Files } from '../helpers/tinyPacks.ts';
import { tinyHeroes, tinyStories, withStories } from '../helpers/tinyStories.ts';

const load = async (files: Files) => {
  const source = memorySource(files);
  return loadBundle(source, await loadCatalog(source), 'thu');
};
/** Issues of the tiny campaign after a change of its stories. */
const issuesOf = async (change: (stories: any, heroes: any) => void) => {
  const [stories, heroes] = [tinyStories(), tinyHeroes()];
  change(stories, heroes);
  const { bundle, issues } = await load(withStories(tinyPacks(), stories, heroes));
  return { isOpen: bundle !== null, issues: issues.map(({ path, level }) => [path, level]) };
};

test('a campaign may bring stories, or do without', async () => {
  const { bundle, issues } = await load(withStories(tinyPacks()));
  expect(issues).toEqual([]);
  expect(bundle?.stories?.stories.map(({ id, stage }) => [id, stage])).toEqual([['cha-me', 'birth'], ['choi', 'childhood'], ['co-lau', 'childhood'], ['hoc', 'youth'], ['quan', 'rise'], ['loan', 'eve']]);
  expect(bundle?.stories?.stories[2]).toMatchObject({ only: ['do'], show: 4 });
  expect(bundle?.stories?.stories[2]?.options[2]).toEqual({ id: 'co', text: 'Bẻ lau làm cờ', told: 'Bạn bẻ lau làm cờ.', boon: 'kho', note: { kind: 'chronicle', source: 'Sách A' }, only: [] });
  expect(bundle?.stories?.heroes.do).toEqual({ about: ['Người Đỏ.'], history: ['Mất sớm.'] });
  expect(bundle?.stories?.pictures).toEqual({ 'backs/lang': 'stories/chuyen/backs/lang.svg', 'figures/nguoi': 'stories/chuyen/figures/nguoi.svg' });
  const without = await load(tinyPacks());
  expect([without.bundle?.stories, without.issues]).toEqual([null, []]);
});

test('mistakes that would break the telling lock the campaign', async () => {
  const wrong: [(stories: any) => void, string][] = [
    [(s) => (s.stories[1].options[0].boon = 'vang'), 'stories[1].options[0].boon'],
    [(s) => (s.stories[1].stage = 'old'), 'stories[1].stage'],
    [(s) => s.stories.splice(3, 1), 'stories'],
    [(s) => (s.stories[1].only = ['do']), 'stories'],
    [(s) => (s.stories[1].options = s.stories[1].options.slice(0, 1)), 'stories[1].options'],
    [(s) => (s.stories[1].options[1].only = ['do']), 'stories[1].options'],
    // Nobody is offered the same twice, so this would leave a single choice.
    [(s) => (s.stories[1].options[1].boon = 'kho'), 'stories[1].options'],
    [(s) => (s.stories[1].openings = []), 'stories[1].openings'],
    [(s) => (s.stories[1].id = 'cha-me'), 'stories[1].id'],
    [(s) => (s.stories[1].id = 'eve'), 'stories[1].id'],
    // Both would always be offered to the same lord.
    [(s) => s.stories[2].options.push({ ...s.stories[2].options[2], id: 'co-hai' }), 'stories[2].options[3].boon'],
    [(s) => (s.stories[1].options[1].id = 'mot'), 'stories[1].options[1].id'],
    [(s) => (s.stories[1].show = 1), 'stories[1].show'],
    [(s) => (s.stories[2].options[2].note.kind = 'rumour'), 'stories[2].options[2].note.kind'],
    [(s) => (s.stories[2].options[2].note.source = ''), 'stories[2].options[2].note.source'],
  ];
  for (const [change, path] of wrong) expect([path, await issuesOf(change)]).toEqual([path, { isOpen: false, issues: [[path, 'error']] }]);
});

test('what is only missing or not needed is a warning', async () => {
  const missing: [(stories: any, heroes: any) => void, string][] = [
    [(s) => (s.stories[1].scene = { back: 'bien', figures: [] }), 'stories[1].scene.back'],
    [(s) => (s.stories[1].scene = { back: 'lang', figures: [{ id: 'voi', x: 1, y: 1, height: 1 }] }), 'stories[1].scene.figures[0].id'],
    [(_, h) => delete h.heroes.xanh, 'heroes'],
    // Another campaign may use the pack with fewer lords.
    [(_, h) => (h.heroes.vang = { about: ['Ai đó.'], history: [] }), 'heroes.vang'],
    [(s) => s.stories[2].only.push('vang'), 'stories[2].only[1]'],
  ];
  for (const [change, path] of missing) expect([path, await issuesOf(change)]).toEqual([path, { isOpen: true, issues: [[path, 'warning']] }]);
});

test('a picture of its own replaces the parts of a scene', async () => {
  const stories = tinyStories();
  stories.stories[1].scene = { back: 'bien', figures: [] };
  const { bundle, issues } = await load({ ...withStories(tinyPacks(), stories), 'stories/chuyen/scenes/choi.png': new Uint8Array(1) });
  expect(issues).toEqual([]);
  expect(bundle?.stories?.pictures['scenes/choi']).toBe('stories/chuyen/scenes/choi.png');
});

test('stories can extend others, pictures included', async () => {
  let files: Files = {
    ...withStories(tinyPacks()),
    'stories/rieng/pack.json': JSON.stringify({ id: 'rieng', type: 'stories', name: 'Riêng', format: 1, extends: 'chuyen' }),
    'stories/rieng/heroes.json': JSON.stringify({ history: ['Kết khác.'] }), 'stories/rieng/backs/lang.webp': new Uint8Array(1),
  };
  files = editJson(files, 'campaigns/thu/campaign.json', (c) => (c.stories = 'rieng'));
  const { bundle, issues } = await load(files);
  expect(issues).toEqual([]);
  expect([bundle?.stories?.history, bundle?.stories?.stories.length]).toEqual([['Kết khác.'], 6]);
  expect(bundle?.stories?.pictures).toMatchObject({ 'backs/lang': 'stories/rieng/backs/lang.webp', 'figures/nguoi': 'stories/chuyen/figures/nguoi.svg' });
});

test('a pack that is not there is an error, and one that nobody uses can be checked alone', async () => {
  const { bundle, issues } = await load(editJson(tinyPacks(), 'campaigns/thu/campaign.json', (c) => (c.stories = 'khong-co')));
  expect([bundle, issues.map(({ path }) => path)]).toEqual([null, ['stories']]);
  const source = memorySource(withStories(tinyPacks()));
  expect(await checkPack(source, await loadCatalog(source), 'stories', 'chuyen')).toEqual([]);
});

test('a pack without one of its files, or with one that is broken, locks the campaign', async () => {
  for (const file of ['stories.json', 'heroes.json']) {
    const { [`stories/chuyen/${file}`]: _, ...missing } = withStories(tinyPacks());
    for (const files of [missing, { ...withStories(tinyPacks()), [`stories/chuyen/${file}`]: '{ broken' }]) {
      const { bundle, issues } = await load(files);
      expect([bundle, issues.some(({ level }) => level === 'error')]).toEqual([null, true]);
    }
  }
});
