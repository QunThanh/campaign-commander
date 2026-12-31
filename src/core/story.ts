import { isSure, STAGES, type Story, type StoryOption, type StoryPack } from './packs/stories.ts';
import { randomIndex, shuffled } from './random.ts';

/** A story as it is told in one game: which opening, and which options in which order. */
export interface DrawnStory { story: string; opening: number; options: string[] }
export interface Choice { story: string; option: string }

type Dice = { random: number };
/** Keeps the choices for the player from following the drawing of the stories. */
const OTHER_DICE = 0x5bd1e995;

const isFor = ({ only }: Pick<StoryOption, 'only'>, faction: string): boolean => only.length === 0 || only.includes(faction);

/** Options written for this lord or found in the sources always come; the others fill up what is left, and none gives the same twice. */
function drawOptions(story: Story, faction: string, dice: Dice): string[] {
  const open = story.options.filter((option) => isFor(option, faction));
  const sure = open.filter(isSure);
  const others: StoryOption[] = [];
  for (const option of shuffled(dice, open.filter((one) => !sure.includes(one)))) {
    if (sure.length + others.length >= story.show) break;
    if (![...sure, ...others].some(({ boon }) => boon === option.boon)) others.push(option);
  }
  return shuffled(dice, [...sure, ...others]).map(({ id }) => id);
}

/** Written for this lord, as a whole or in one of its options. */
const isOwn = ({ only, options }: Story, faction: string): boolean => only.length > 0 || options.some((option) => option.only.includes(faction));

/** One story for every stage of the life of a lord: their own when there is one. */
export function drawStories(pack: StoryPack, faction: string, seed: number): DrawnStory[] {
  const dice: Dice = { random: seed >>> 0 };
  return STAGES.flatMap((stage) => {
    const told = pack.stories.filter((story) => story.stage === stage && isFor(story, faction));
    const own = told.filter((story) => isOwn(story, faction));
    const pool = own.length > 0 ? own : told;
    const story = pool[randomIndex(dice, pool.length)];
    return story ? [{ story: story.id, opening: randomIndex(dice, story.openings.length), options: drawOptions(story, faction, dice) }] : [];
  });
}

/** Fills up what has not been chosen. `chosen` belongs to the first stories. */
export function chooseForMe(drawn: readonly DrawnStory[], chosen: readonly Choice[], seed: number): Choice[] {
  const dice: Dice = { random: (seed ^ OTHER_DICE) >>> 0 };
  return drawn.flatMap(({ story, options }, i) => {
    const option = options[randomIndex(dice, options.length)];
    return chosen[i] ?? (option === undefined ? [] : { story, option });
  });
}

/** The story and the option of a choice, or null when the pack no longer has them. */
export function optionOf(pack: StoryPack, choice: Choice): { story: Story; option: StoryOption } | null {
  const story = pack.stories.find(({ id }) => id === choice.story);
  const option = story?.options.find(({ id }) => id === choice.option);
  return story && option ? { story, option } : null;
}

export const boonsOf = (pack: StoryPack, choices: readonly Choice[]): string[] => choices.flatMap((choice) => optionOf(pack, choice)?.option.boon ?? []);
