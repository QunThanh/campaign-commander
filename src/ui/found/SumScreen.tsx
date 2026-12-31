import { useState } from 'react';
import { dateOf } from '../../core/calendar.ts';
import { FOUNDED, type NewCountry } from '../../core/founding.ts';
import type { Difficulty } from '../../core/packs/types.ts';
import type { World } from '../../core/rules.ts';
import { boonsOf, type Choice } from '../../core/story.ts';
import { Flag } from '../art.tsx';
import { Difficulties } from '../Difficulties.tsx';
import { Life } from '../Life.tsx';
import { replaceQuestion, foundedWords, kingWords, TEXT } from '../words.ts';
import type { SavedNote } from '../savedGames.ts';
import { useSettled } from '../settled.ts';
import { provincesOf, seatOf } from './pickLand.ts';
import { Steps } from './Steps.tsx';

const { found: LABEL } = TEXT;

interface Props {
  world: World;
  country: NewCountry;
  story: readonly Choice[];
  difficulty: Difficulty;
  /** The saved game that a new one would replace. */
  saved: SavedNote | null;
  onDifficulty: (difficulty: Difficulty) => void;
  onStart: () => void;
  onBack: () => void;
}

/** What the player is before the first day, and the last word before it. */
export function SumScreen({ world, country, story, difficulty, saved, onDifficulty, onStart, onBack }: Props) {
  const { bundle } = world;
  const { campaign, map, balance, stories } = bundle;
  const question = replaceQuestion(saved, 'founded');
  const [isAsked, setIsAsked] = useState(false);
  // The second click of a double click must not answer the question.
  const isSettled = useSettled(isAsked);
  const capital = map.provinces.find(({ id }) => id === seatOf(world, country))?.name ?? '?';
  const onBegin = () => {
    if (question === null) return onStart();
    setIsAsked(true);
  };
  return (
    <Steps now={2}>
      <div className="fate">
        <div className="self">
          <Flag id={FOUNDED} color={country.color} index={0} own={country.flag} />
          <div><h2>{kingWords(country.king, country.name)}</h2><p>{foundedWords(campaign.calendar && dateOf(campaign.calendar, 1), capital, provincesOf(world, country).length)}</p></div>
        </div>
        {stories && <Life bundle={bundle} story={story} boons={boonsOf(stories, story)} />}
        {stories && <p className="muted">{LABEL.invented}</p>}
      </div>
      <div className="setup-foot">
        <Difficulties balance={balance} picked={difficulty} onPick={onDifficulty} />
        {isAsked && (
          <div className="question" role="alertdialog" aria-label={TEXT.setup.startAnew} inert={!isSettled}>
            <p>{question}</p>
            <div className="buttons">
              <button type="button" className="danger" onClick={onStart}>{TEXT.setup.replace}</button>
              <button type="button" onClick={() => setIsAsked(false)}>{TEXT.cancel}</button>
            </div>
          </div>
        )}
        {!isAsked && (
          <div className="buttons">
            <button type="button" className="primary" onClick={onBegin}>{TEXT.setup.start}</button>
            <button type="button" onClick={onBack}>{TEXT.back}</button>
          </div>
        )}
      </div>
    </Steps>
  );
}
