import path from 'node:path';
import { beforeAll, describe, expect, test } from 'vitest';
import { fsSource } from '../../electron/packFiles.ts';
import { loadBundle } from '../../src/core/packs/bundle.ts';
import { loadCatalog } from '../../src/core/packs/catalog.ts';
import { STAGES, type StoryPack } from '../../src/core/packs/stories.ts';
import type { Bundle } from '../../src/core/packs/types.ts';
import { boonsOf, chooseForMe, drawStories } from '../../src/core/story.ts';

// The stories that are shipped with the game, as the player meets them.
let bundles: Bundle[] = [];
let pack: StoryPack;
beforeAll(async () => {
  const source = fsSource(path.resolve('packs'));
  const catalog = await loadCatalog(source);
  const loaded = await Promise.all([...catalog.packs.campaigns.keys()].map((id) => loadBundle(source, catalog, id)));
  expect(loaded.flatMap(({ issues }) => issues)).toEqual([]);
  bundles = loaded.flatMap(({ bundle }) => bundle ?? []).filter(({ stories }) => stories);
  pack = bundles[0]!.stories!;
});

test('every campaign has stories, and every lord a life before and after', () => {
  expect(bundles).toHaveLength(2);
  for (const { campaign, stories } of bundles) expect(campaign.factions.filter(({ id }) => !stories?.heroes[id]?.about.length || !stories.heroes[id]?.history.length)).toEqual([]);
});

test('there are four stories of the birth, eight for every later stage, and one of their own for every lord', () => {
  expect(pack.stories).toHaveLength(50);
  const shared = pack.stories.filter(({ only }) => only.length === 0);
  expect(STAGES.map((stage) => shared.filter((story) => story.stage === stage).length)).toEqual([4, 8, 8, 8, 8]);
  for (const { id } of bundles[0]!.campaign.factions) expect([id, pack.stories.some(({ only }) => only.includes(id))]).toEqual([id, true]);
});

test('every story of a lord has a choice from the sources', () => {
  for (const story of pack.stories.filter(({ only }) => only.length > 0)) expect([story.id, story.options.some(({ note }) => note)]).toEqual([story.id, true]);
});

test('every boon can be won, and none turns up too often', () => {
  const shared = pack.stories.filter(({ only }) => only.length === 0).flatMap(({ options }) => options.filter(({ only }) => only.length === 0).map(({ boon }) => boon));
  const times = Object.fromEntries(Object.keys(bundles[0]!.balance.boons).map((id) => [id, shared.filter((boon) => boon === id).length]));
  expect(Object.values(times).every((count) => count >= 6 && count <= 9)).toBe(true);
});

test('texts are short enough for their place', () => {
  for (const { id, openings, options } of pack.stories) {
    for (const opening of openings) expect([id, opening.length <= 230]).toEqual([id, true]);
    for (const option of options) expect([id, option.id, option.text.length <= 60, option.told.length <= 110]).toEqual([id, option.id, true, true]);
  }
});

describe('drawn for every lord', () => {
  test('five stories with three or four choices, four in a shared one, all with different boons', () => {
    for (const { id } of bundles[0]!.campaign.factions) {
      for (let seed = 0; seed < 100; seed++) {
        const drawn = drawStories(pack, id, seed);
        expect(drawn).toHaveLength(5);
        for (const { story, options } of drawn) {
          const boons = boonsOf(pack, options.map((option) => ({ story, option })));
          expect([id, story, options.length >= 3 && options.length <= 4, new Set(boons).size]).toEqual([id, story, true, options.length]);
          if (pack.stories.find((one) => one.id === story)?.only.length === 0) expect([id, story, options.length]).toEqual([id, story, 4]);
        }
        expect(boonsOf(pack, chooseForMe(drawn, [], seed))).toHaveLength(5);
      }
    }
  });

  test('whoever has parents in the sources is always asked about them', () => {
    const known = new Set(pack.stories.find(({ id }) => id === 'parents')?.options.flatMap(({ only }) => only));
    expect(known.size).toBeGreaterThan(0);
    for (const id of known) for (let seed = 0; seed < 100; seed++) expect([id, drawStories(pack, id, seed)[0]?.story]).toEqual([id, 'parents']);
  });
});

test('flags can be put together, and countries founded', () => {
  for (const { flagKit, balance } of bundles) {
    expect([flagKit?.paints.length, flagKit?.inks.length, flagKit?.designs.length, flagKit?.emblems.length]).toEqual([12, 8, 10, 11]);
    expect(balance.founding).toEqual({ extra: 2, people: 30000, buildings: ['thanh', 'tuong', 'trai', 'cho'] });
  }
});
