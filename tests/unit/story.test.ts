import { expect, test } from 'vitest';
import { STAGES, type Story, type StoryPack } from '../../src/core/packs/stories.ts';
import { boonsOf, chooseForMe, drawStories, optionOf } from '../../src/core/story.ts';

const scene = { back: 'x', figures: [] };
const option = (id: string, boon: string, more: object = {}) => ({ id, text: id, told: id, boon, note: null, only: [], ...more });
const note = { kind: 'chronicle', source: 'A' } as const;
const story = (id: string, stage: Story['stage'], more: Partial<Story> = {}): Story =>
  ({ id, stage, openings: ['1', '2', '3'], question: '?', scene, only: [], show: 4, options: [option('a', 'attack'), option('b', 'defence'), option('c', 'calm')], ...more });
const pack: StoryPack = {
  pictures: {}, heroes: {}, eve: { scene, text: '' }, history: [],
  stories: [
    story('parents', 'birth', { options: [option('trade', 'treasury'), option('fish', 'port'), option('farm', 'births'), option('fight', 'camp'), option('iron', 'forge'), option('true', 'port', { note, only: ['hero'] })] }),
    ...(['childhood', 'youth', 'rise', 'eve'] as const).flatMap((stage) => [1, 2, 3].map((i) => story(`${stage}-${i}`, stage))),
    story('own', 'childhood', { only: ['hero'], show: 3, options: [option('a', 'attack'), option('b', 'defence'), option('c', 'calm'), option('real', 'joint', { note })] }),
  ],
};
const SEEDS = Array.from({ length: 200 }, (_, seed) => seed * 7919);
const stageOf = (id: string) => pack.stories.find((one) => one.id === id)?.stage;

test('the same seed tells the same five stories, one for every stage in order', () => {
  expect(drawStories(pack, 'plain', 5)).toEqual(drawStories(pack, 'plain', 5));
  for (const seed of SEEDS) expect(drawStories(pack, 'plain', seed).map((one) => stageOf(one.story))).toEqual([...STAGES]);
  expect(new Set(SEEDS.map((seed) => JSON.stringify(drawStories(pack, 'plain', seed)))).size).toBeGreaterThan(150);
  expect(new Set(SEEDS.map((seed) => drawStories(pack, 'plain', seed)[0]?.opening))).toEqual(new Set([0, 1, 2]));
});

test('the story of a hero always comes, and nobody else ever meets it', () => {
  for (const seed of SEEDS) {
    expect(drawStories(pack, 'hero', seed)[1]?.story).toBe('own');
    expect(drawStories(pack, 'plain', seed).map((one) => one.story)).not.toContain('own');
    expect(drawStories(pack, 'plain', seed)[0]?.options).not.toContain('true');
  }
});

test('a choice from the sources is always among the options, and no other one gives the same', () => {
  for (const seed of SEEDS) {
    const [parents, own] = drawStories(pack, 'hero', seed);
    expect(parents?.options).toContain('true');
    expect(parents?.options).not.toContain('fish');
    expect(parents?.options).toHaveLength(4);
    expect(own?.options).toContain('real');
    expect(own?.options).toHaveLength(3);
  }
  // It does not always stand in the same place.
  expect(new Set(SEEDS.map((seed) => drawStories(pack, 'hero', seed)[0]?.options.indexOf('true'))).size).toBe(4);
});

test('choosing for the player keeps what was chosen and picks only what was drawn', () => {
  for (const seed of SEEDS) {
    const drawn = drawStories(pack, 'hero', seed);
    const chosen = [{ story: drawn[0]!.story, option: drawn[0]!.options[1]! }];
    const all = chooseForMe(drawn, chosen, seed);
    expect(all.slice(0, 1)).toEqual(chosen);
    expect(all.map((one) => one.story)).toEqual(drawn.map((one) => one.story));
    all.forEach((one, i) => expect(drawn[i]?.options).toContain(one.option));
  }
});

test('choices become boons; those that are gone from the pack are left out', () => {
  expect(boonsOf(pack, [{ story: 'parents', option: 'trade' }, { story: 'own', option: 'real' }, { story: 'gone', option: 'a' }, { story: 'own', option: 'gone' }])).toEqual(['treasury', 'joint']);
  expect(optionOf(pack, { story: 'own', option: 'real' })?.option.note).toEqual(note);
});

test('a story with an option of their own goes before the others', () => {
  const births = [story('plain-birth', 'birth'), story('real-birth', 'birth', { options: [...story('x', 'birth').options, option('real', 'joint', { note, only: ['do'] })] })];
  const shared: StoryPack = { ...pack, stories: [...births, ...pack.stories.filter(({ stage }) => stage !== 'birth')] };
  const firstOf = (faction: string) => new Set(SEEDS.slice(0, 100).map((seed) => drawStories(shared, faction, seed)[0]?.story));
  expect(firstOf('do')).toEqual(new Set(['real-birth']));
  expect(firstOf('xanh')).toEqual(new Set(['plain-birth', 'real-birth']));
});
