import { useEffect, useRef } from 'react';
import type { Game } from '../../core/game.ts';
import { EVE } from '../../core/packs/stories.ts';
import { hasLife, Life } from '../Life.tsx';
import { Scene } from '../Scene.tsx';
import { endWords, TEXT } from '../words.ts';

const { ending: LABEL } = TEXT;

interface Props {
  game: Game;
  /** Whether it takes the focus and clicks already. */
  isReady: boolean;
  /** Null when there is nothing to see again. */
  onAgain: (() => void) | null;
  onMap: () => void;
  onExit: () => void;
}

/** What came of it, and what became of the lord in the sources. */
export function EndPage({ game, isReady, onAgain, onMap, onExit }: Props) {
  const { bundle, state } = game;
  const { stories } = bundle;
  const { outcome, player, story, boons } = state;
  const exitRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isReady) exitRef.current?.focus();
  }, [isReady]);
  if (!outcome) return null;
  const history = [...(stories?.heroes[state.factions[player]?.id ?? '']?.history ?? []), ...(stories?.history ?? [])];
  return (
    <div className="end-page">
      {stories && <Scene id={EVE} parts={stories.eve.scene} />}
      <div className="sheet">
        <header>
          <h1>{TEXT.game[outcome]}</h1>
          {endWords(game).map((line) => <p key={line}>{line}</p>)}
        </header>
        {hasLife(bundle, story) && <section><h2>{TEXT.story.life}</h2><Life bundle={bundle} story={story} boons={boons} /></section>}
        {history.length > 0 && <section className="history"><h2>{LABEL.history}</h2>{history.map((line) => <p key={line}>{line}</p>)}</section>}
        <div className="buttons">
          <button type="button" className="primary" ref={exitRef} onClick={onExit}>{TEXT.setup.back}</button>
          {onAgain && <button type="button" onClick={onAgain}>{LABEL.again}</button>}
          <button type="button" onClick={onMap}>{LABEL.map}</button>
        </div>
      </div>
    </div>
  );
}
