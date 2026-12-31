import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { dateOf } from '../core/calendar.ts';
import { STAGES, type Story, type StoryPack } from '../core/packs/stories.ts';
import type { World } from '../core/rules.ts';
import { boonsOf, chooseForMe, drawStories, type Choice, type DrawnStory } from '../core/story.ts';
import { BundleContext } from './art.tsx';
import { newSeed } from './bridge.ts';
import { Life, Star } from './Life.tsx';
import { Scene } from './Scene.tsx';
import { useSettled } from './settled.ts';
import { SoundContext } from './soundBox.ts';
import { boonWords, startWords, STAGE_NAMES, TEXT } from './words.ts';

const { story: LABEL } = TEXT;

interface Props {
  world: World;
  stories: StoryPack;
  player: string;
  /** Decides which stories are told. */
  seed: number;
  /** Chance has answered everything already. */
  isRandom: boolean;
  /** What has been answered before the player came back to the stories. */
  answered?: readonly Choice[];
  /** Hears of every answer. */
  onAnswers?: (choices: Choice[]) => void;
  /** From the usual sum of it all into the game. */
  onStart?: (story: Choice[]) => void;
  onBack: () => void;
  /** Shown after the last story in place of the usual sum of it all. */
  renderSum?: (story: Choice[], onBack: () => void) => ReactNode;
}

/** The life of a lord before the campaign: five stories to answer, then what they add up to. */
export function StoryScreen({ world, stories, player, seed, isRandom, answered = [], onAnswers, onStart, onBack, renderSum }: Props) {
  const { bundle } = world;
  const { campaign } = bundle;
  const sounds = useContext(SoundContext);
  useEffect(() => {
    sounds?.play('opening', { isLoop: true });
    return () => sounds?.hush();
  }, [sounds]);
  const drawn = useMemo(() => drawStories(stories, player, seed), [player, seed, stories]);
  // Always the answers to the first stories, without gaps.
  const [choices, setChoices] = useState<Choice[]>(() => (isRandom ? chooseForMe(drawn, [], newSeed()) : [...answered]));
  const [step, setStep] = useState(isRandom ? drawn.length : 0);

  useEffect(() => onAnswers?.(choices), [choices, onAnswers]);

  const onAnswer = useCallback((choice: Choice) => setChoices((all) => [...all.slice(0, step), choice, ...all.slice(step + 1)]), [step]);
  const onRest = useCallback(() => {
    // Later answers are chosen anew as well: the button is only pressed for something else.
    setChoices((all) => chooseForMe(drawn, all.slice(0, step + 1), newSeed()));
    setStep(drawn.length);
  }, [drawn, step]);
  const onPrevious = useCallback(() => {
    if (step === 0) return onBack();
    setStep(step - 1);
  }, [onBack, step]);

  const told = drawn[step];
  const story = stories.stories.find(({ id }) => id === told?.story);
  const name = campaign.factions.find(({ id }) => id === player)?.name ?? '';
  return (
    <BundleContext value={bundle}>
      {told && story && (
        <Tale key={story.id} world={world} story={story} told={told} chosen={choices[step]?.option ?? null}
          onAnswer={onAnswer} onNext={() => setStep(step + 1)} onRest={onRest} onBack={onPrevious} onHelp={() => {
            const choice = chooseForMe(drawn, choices.slice(0, step), newSeed())[step];
            if (choice) onAnswer(choice);
          }} />
      )}
      {!(told && story) && renderSum?.(choices, onPrevious)}
      {!(told && story) && !renderSum && (
        <Summary title={startWords(name, campaign.calendar && dateOf(campaign.calendar, 1))} onStart={() => onStart?.(choices)} onBack={onPrevious}>
          <Life bundle={bundle} story={choices} boons={boonsOf(stories, choices)} />
        </Summary>
      )}
    </BundleContext>
  );
}

function Summary({ title, children, onStart, onBack }: { title: string; children: ReactNode; onStart: () => void; onBack: () => void }) {
  const headRef = useRef<HTMLHeadingElement>(null);
  const isSettled = useSettled();
  useEffect(() => {
    if (isSettled) headRef.current?.focus({ preventScroll: true });
  }, [isSettled]);
  return (
    <main className="setup sum" inert={!isSettled}>
      <h1 ref={headRef} tabIndex={-1}>{title}</h1>
      {children}
      <p className="muted">{LABEL.invented}</p>
      <div className="buttons">
        <button type="button" className="primary" onClick={onStart}>{TEXT.setup.start}</button>
        <button type="button" onClick={onBack}>{TEXT.back}</button>
      </div>
    </main>
  );
}

interface TaleProps {
  world: World;
  story: Story;
  told: DrawnStory;
  chosen: string | null;
  onAnswer: (choice: Choice) => void;
  onNext: () => void;
  onHelp: () => void;
  onRest: () => void;
  onBack: () => void;
}

function Tale({ world: { bundle }, story, told, chosen, onAnswer, onNext, onHelp, onRest, onBack }: TaleProps) {
  const headRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headRef.current?.focus({ preventScroll: true }), []);
  const now = STAGES.indexOf(story.stage);
  const stepOf = (i: number) => (i < now ? 'done' : 'next');
  return (
    <main className="setup story">
      <Scene id={story.id} parts={story.scene} isNarrow />
      <section className="tale">
        <ol className="steps">
          {STAGES.map((stage, i) => <li key={stage} className={i === now ? 'now' : stepOf(i)} aria-current={i === now ? 'step' : undefined}>{STAGE_NAMES[stage]}</li>)}
        </ol>
        <p className="opening">{story.openings[told.opening]}</p>
        <h2 ref={headRef} tabIndex={-1}>{story.question}</h2>
        <ul className="answers">
          {told.options.map((id) => {
            const option = story.options.find((one) => one.id === id);
            if (!option) return null;
            return (
              <li key={id}>
                <button type="button" className="answer" aria-pressed={chosen === id} onClick={() => onAnswer({ story: story.id, option: id })}>
                  <strong>{option.text}</strong><small>{boonWords(bundle, option.boon)}</small>
                </button>
                {option.note && <Star note={option.note} />}
              </li>
            );
          })}
        </ul>
        <p className="muted">{LABEL.invented}</p>
        <div className="buttons">
          <button type="button" className="primary" disabled={chosen === null} onClick={onNext}>{LABEL.next}</button>
          <button type="button" onClick={onHelp}>{LABEL.help}</button>
          <button type="button" onClick={onRest}>{LABEL.rest}</button>
          <button type="button" onClick={onBack}>{TEXT.back}</button>
        </div>
      </section>
    </main>
  );
}
