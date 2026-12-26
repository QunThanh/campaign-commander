import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { framesOf } from '../../core/chronicle.ts';
import type { Game } from '../../core/game.ts';
import { EVE } from '../../core/packs/stories.ts';
import { optionOf } from '../../core/story.ts';
import { useOwnKeys } from '../keys.ts';
import { useSettled } from '../settled.ts';
import { SoundContext } from '../soundBox.ts';
import { TEXT } from '../words.ts';
import { EndPage } from './EndPage.tsx';
import { Film, type Shot } from './Film.tsx';
import { Timelapse } from './Timelapse.tsx';

type Part = 'film' | 'timelapse' | 'page';

/** The life that was told before the campaign, or nothing when the pack no longer has any of it. */
function shotsOf({ bundle: { stories }, state }: Game): Shot[] {
  if (!stories) return [];
  const told = state.story.flatMap((choice) => optionOf(stories, choice) ?? []).map(({ story: { id, scene }, option }) => ({ id, scene, text: option.told }));
  return told.length > 0 ? [...told, { id: EVE, scene: stories.eve.scene, text: stories.eve.text }] : [];
}

interface Props {
  game: Game;
  /** Straight to the last page: the rest has been seen. */
  isSeen: boolean;
  onMap: () => void;
  onExit: () => void;
}

/** The end of a game: a film and the map in a hurry after a victory, then a page that stays. */
export function Ending({ game, isSeen, onMap, onExit }: Props) {
  const { world, state } = game;
  const hasWon = state.outcome === 'won';
  const shots = useMemo(() => (hasWon ? shotsOf(game) : []), [game, hasWon]);
  const frames = useMemo(() => {
    const all = hasWon ? framesOf(world, state) : [];
    return all.some(({ gained }) => gained.length > 0) ? all : [];
  }, [hasWon, state, world]);
  const parts = useMemo<Part[]>(() => [...(shots.length > 0 ? ['film' as const] : []), ...(frames.length > 0 ? ['timelapse' as const] : []), 'page'], [frames, shots]);
  const [step, setStep] = useState(isSeen ? parts.length - 1 : 0);
  const part = parts[Math.min(step, parts.length - 1)];
  const onNext = useCallback(() => setStep((now) => now + 1), []);
  const isReady = useSettled(step);
  const sounds = useContext(SoundContext);
  const onMusic = useCallback(() => sounds?.play(hasWon ? 'victory' : 'defeat'), [hasWon, sounds]);
  useEffect(() => {
    if (!isSeen) onMusic();
    return () => sounds?.hush();
  }, [isSeen, onMusic, sounds]);
  const onAgain = () => {
    onMusic();
    setStep(0);
  };
  useOwnKeys({ isReady, onSpace: part === 'page' ? null : onNext, onEscape: part === 'page' ? onMap : onNext });

  // As a modal dialog it takes the focus from everything behind it.
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
  }, []);
  return (
    <dialog className="ending setup" ref={dialogRef} aria-label={TEXT.game.over} onCancel={(event) => event.preventDefault()}>
      {/* It may appear right under a click that was meant to end the turn. */}
      <div inert={!isReady}>
        {part === 'film' && <Film shots={shots} onEnd={onNext} />}
        {part === 'timelapse' && <Timelapse game={game} frames={frames} onEnd={onNext} />}
        {part === 'page' && <EndPage game={game} isReady={isReady} onAgain={parts.length > 1 ? onAgain : null} onMap={onMap} onExit={onExit} />}
        {part !== 'page' && <button type="button" className="skip" onClick={onNext}>{TEXT.ending.skip}</button>}
      </div>
    </dialog>
  );
}
