import type { Checker } from './checker.ts';

/** The parts of a life before the campaign, in order: one story is told for each. */
export const STAGES = ['birth', 'childhood', 'youth', 'rise', 'eve'] as const;
export type Stage = (typeof STAGES)[number];

/** Where a choice is written down. Choices without a note are invented. */
export interface StoryNote { kind: 'chronicle' | 'legend'; source: string }
/** `told` is the sentence that is remembered of it. `only` lists the factions that may choose it; empty means everybody. */
export interface StoryOption { id: string; text: string; told: string; boon: string; note: StoryNote | null; only: string[] }
/** Pictures are drawn on a field of 1600 by 900. A figure stands with the middle of its feet at x and y. */
export interface Figure { id: string; x: number; y: number; height: number; isTurned: boolean }
export interface SceneParts { back: string; figures: Figure[] }
/** One of the `openings` is told. `show` is the most options offered at a time. */
export interface Story { id: string; stage: Stage; openings: string[]; question: string; scene: SceneParts; only: string[]; show: number; options: StoryOption[] }
/** `about` introduces a lord, `history` tells after the game what became of them. */
export interface Hero { about: string[]; history: string[] }
export interface StoryPack {
  heroes: Record<string, Hero>;
  stories: Story[];
  /** The last picture before the campaign. */
  eve: { scene: SceneParts; text: string };
  history: string[];
  /** "backs/village" -> its file. `scenes/<story>` is a picture that replaces the parts of a scene. */
  pictures: Record<string, string>;
}
/** The two files of a pack, before its pictures are known. */
export type StoryTexts = Omit<StoryPack, 'pictures'>;

const DEFAULT_SHOW = 4;
const FEWEST = 2;
const NOTE_KINDS = ['chronicle', 'legend'] as const;
/** The story of the last picture. */
export const EVE = 'eve';

const texts = (value: unknown, path: string, check: Checker): string[] => check.list(value, path, (v, at) => check.text(v, at));
const ids = (value: unknown, path: string, check: Checker): string[] => (value === undefined ? [] : check.list(value, path, (v, at) => check.id(v, at)));

function readScene(value: unknown, path: string, check: Checker): SceneParts {
  const json = check.record(value, path);
  return {
    back: check.id(json.back, `${path}.back`),
    figures: json.figures === undefined ? [] : check.list(json.figures, `${path}.figures`, (item, at) => {
      const figure = check.record(item, at);
      return {
        id: check.id(figure.id, `${at}.id`), x: check.number(figure.x, `${at}.x`), y: check.number(figure.y, `${at}.y`), height: check.positive(figure.height, `${at}.height`),
        isTurned: figure.isTurned === undefined ? false : check.yesNo(figure.isTurned, `${at}.isTurned`),
      };
    }),
  };
}

/** Options written for some lords or found in the sources are always offered. */
export const isSure = ({ only, note }: Pick<StoryOption, 'only' | 'note'>): boolean => only.length > 0 || note !== null;

function readOption(item: unknown, path: string, check: Checker): StoryOption {
  const json = check.record(item, path);
  const note = json.note === undefined ? null : check.record(json.note, `${path}.note`);
  return {
    id: check.id(json.id, `${path}.id`), text: check.text(json.text, `${path}.text`), told: check.text(json.told, `${path}.told`), boon: check.text(json.boon, `${path}.boon`),
    note: note && { kind: check.oneOf(note.kind, `${path}.note.kind`, NOTE_KINDS), source: check.text(note.source, `${path}.note.source`) },
    only: ids(json.only, `${path}.only`, check),
  };
}

function readStory(item: unknown, path: string, check: Checker): Story {
  const json = check.record(item, path);
  const story: Story = {
    id: check.id(json.id, `${path}.id`), stage: check.oneOf(json.stage, `${path}.stage`, STAGES), openings: texts(json.openings, `${path}.openings`, check),
    question: check.text(json.question, `${path}.question`), scene: readScene(json.scene, `${path}.scene`, check), only: ids(json.only, `${path}.only`, check),
    show: json.show === undefined ? DEFAULT_SHOW : check.integer(json.show, `${path}.show`, FEWEST, 9),
    options: check.list(json.options, `${path}.options`, (option, at) => readOption(option, at, check)),
  };
  if (Array.isArray(json.openings) && story.openings.length === 0) check.error(`${path}.openings`, 'Cần ít nhất một lời mở.');
  if (Array.isArray(json.options) && new Set(story.options.filter(({ only }) => only.length === 0).map(({ boon }) => boon)).size < FEWEST) check.error(`${path}.options`, `Cần ít nhất ${FEWEST} lựa chọn khác lợi thế mà ai cũng chọn được.`);
  // These always come together, so nothing keeps two of them from giving the same.
  const sure = story.options.map((option, i) => ({ ...option, i })).filter(isSure);
  for (const { boon, only, i } of sure) {
    const isSame = sure.some((other) => other.i < i && other.boon === boon && (only.length === 0 || other.only.length === 0 || only.some((id) => other.only.includes(id))));
    if (isSame) check.error(`${path}.options[${i}].boon`, `Lợi thế "${boon}" trùng với một lựa chọn luôn đi cùng.`);
  }
  check.unique(story.options, (option) => option.id, (i) => `${path}.options[${i}].id`);
  return story;
}

export function readStories(json: Record<string, unknown>, check: Checker): Pick<StoryTexts, 'stories' | 'eve'> {
  const known = check.issues.length;
  const eve = check.record(json.eve, 'eve');
  const found = {
    stories: check.list(json.stories, 'stories', (item, path) => readStory(item, path, check)),
    eve: { scene: readScene(eve.scene, 'eve.scene', check), text: check.text(eve.text, 'eve.text') },
  };
  check.unique(found.stories, (story) => story.id, (i) => `stories[${i}].id`);
  found.stories.forEach(({ id }, i) => {
    if (id === EVE) check.error(`stories[${i}].id`, `Mã "${EVE}" dành riêng cho tranh cuối.`);
  });
  // Stages are only counted when every story could be read.
  if (check.issues.length > known) return found;
  for (const stage of STAGES) {
    if (!found.stories.some((story) => story.stage === stage && story.only.length === 0)) check.error('stories', `Mốc "${stage}" cần ít nhất một chuyện mà ai cũng gặp được.`);
  }
  return found;
}

export function readHeroes(json: Record<string, unknown>, check: Checker): Pick<StoryTexts, 'heroes' | 'history'> {
  return {
    heroes: check.dictionary(json.heroes, 'heroes', (item, path) => {
      const hero = check.record(item, path);
      return { about: texts(hero.about, `${path}.about`, check), history: texts(hero.history, `${path}.history`, check) };
    }),
    history: texts(json.history, 'history', check),
  };
}

/** Warns of parts without a picture, except where a scene has one of its own. */
export function checkPictures({ stories, eve }: Pick<StoryTexts, 'stories' | 'eve'>, pictures: Record<string, string>, check: Checker): void {
  const missing = (key: string, path: string) => {
    if (!pictures[key]) check.warn(path, `Thiếu ảnh ${key}. Cảnh này sẽ trống phần đó.`);
  };
  const scenes = [...stories.map(({ id, scene }, i) => ({ id, scene, path: `stories[${i}].scene` })), { id: EVE, scene: eve.scene, path: 'eve.scene' }];
  for (const { id, scene, path } of scenes) {
    if (pictures[`scenes/${id}`]) continue;
    missing(`backs/${scene.back}`, `${path}.back`);
    scene.figures.forEach((figure, i) => missing(`figures/${figure.id}`, `${path}.figures[${i}].id`));
  }
}

/** What the campaign and the balance have to know. Lords the campaign does not have are only reported: another campaign may have them. */
export function checkStoryCodes({ stories, heroes }: StoryTexts, boons: ReadonlySet<string>, factions: ReadonlySet<string>, checks: { stories: Checker; heroes: Checker }): void {
  const lords = (only: string[], path: string) => only.forEach((id, i) => {
    if (!factions.has(id)) checks.stories.warn(`${path}.only[${i}]`, `Chiến dịch không có phe "${id}".`);
  });
  stories.forEach((story, i) => {
    lords(story.only, `stories[${i}]`);
    story.options.forEach((option, j) => {
      checks.stories.known(option.boon, boons, `stories[${i}].options[${j}].boon`, 'lợi thế');
      lords(option.only, `stories[${i}].options[${j}]`);
    });
  });
  for (const id of Object.keys(heroes)) if (!factions.has(id)) checks.heroes.warn(`heroes.${id}`, `Chiến dịch không có phe "${id}".`);
  const without = [...factions].filter((id) => !heroes[id]);
  if (without.length > 0) checks.heroes.warn('heroes', `Thiếu lời giới thiệu của: ${without.join(', ')}.`);
}
