import { useEffect, useRef } from 'react';
import type { Game } from '../../core/game.ts';
import { EVE } from '../../core/packs/stories.ts';
import { FOUNDED } from '../../core/founding.ts';
import { FlagOf } from '../panel/parts.tsx';
import { hasLife, Life } from '../Life.tsx';
import { Scene } from '../Scene.tsx';
import { endWords, kingWords, TEXT } from '../words.ts';
import { Versus } from './Versus.tsx';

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
  const country = state.factions[player];
  // The sources know nothing of a country the player has made up.
  const history = country?.id === FOUNDED ? [] : [...(stories?.heroes[country?.id ?? '']?.history ?? []), ...(stories?.history ?? [])];
  const self = country?.king ? kingWords(country.king, country.name) : country?.name;
  return (
    <div className="end-page">
      {stories && <Scene id={EVE} parts={stories.eve.scene} />}
      <div className="sheet">
        <header>
          <FlagOf game={game} faction={player} />
          <div>
            <h1>{TEXT.game[outcome]}</h1>
            <p>{self}</p>
            {endWords(game).map((line) => <p key={line}>{line}</p>)}
          </div>
        </header>
        <Versus game={game} />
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
