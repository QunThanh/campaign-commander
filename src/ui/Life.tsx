import type { StoryNote } from '../core/packs/stories.ts';
import type { Bundle } from '../core/packs/types.ts';
import { optionOf, type Choice } from '../core/story.ts';
import { boonWords, noteWords, STAGE_NAMES } from './words.ts';

/** Marks what is found in the sources, and names them to whoever points at it. */
export function Star({ note }: { note: StoryNote }) {
  const words = noteWords(note);
  return <button type="button" className="star" aria-label={words} >*<span aria-hidden="true">{words}</span></button>;
}

/** Whether the pack still knows any of the choices. */
export const hasLife = ({ stories }: Bundle, story: readonly Choice[]): boolean => stories !== null && story.some((choice) => optionOf(stories, choice));

interface Props {
  bundle: Bundle;
  story: readonly Choice[];
  /** What the player really has: a pack may have changed since the game began. */
  boons: readonly string[];
}

/** What was chosen before the campaign and what it gives, one line for every story. Choices the pack no longer has are left out. */
export function Life({ bundle, story, boons }: Props) {
  const { stories } = bundle;
  const lines = stories ? story.flatMap((choice) => optionOf(stories, choice) ?? []) : [];
  return (
    <ol className="life">
      {lines.map(({ story: { id, stage }, option }) => (
        <li key={id}>
          <span>{STAGE_NAMES[stage]}</span>
          <span>{option.told}{option.note && <Star note={option.note} />}</span>
          {boons.includes(option.boon) && <b>{boonWords(bundle, option.boon)}</b>}
        </li>
      ))}
    </ol>
  );
}
