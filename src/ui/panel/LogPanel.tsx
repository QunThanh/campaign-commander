import { useState } from 'react';
import type { Game } from '../../core/game.ts';
import { eventWords, placeOf, TEXT } from '../words.ts';
import { Fold } from './Fold.tsx';

interface Props {
  game: Game;
  /** The turn this game was started or opened in. */
  startTurn: number;
  onShow: (province: number) => void;
}

/** What happened in the last turn, and what the player's own commands have caused since. */
export function LogPanel({ game, startTurn, onShow }: Props) {
  const { state, events } = game;
  // Closed for one turn only: the next turn opens it again.
  const [closedIn, setClosedIn] = useState<number | null>(null);
  const isOpen = closedIn !== state.turn;
  const lines = events.flatMap((event) => {
    const words = eventWords(game, event);
    return words === null ? [] : [{ words, place: placeOf(state, event) }];
  });
  const isLogLost = state.turn > 1 && state.turn === startTurn;
  if (state.turn === 1 && lines.length === 0) return null;

  return (
    <Fold name={TEXT.log.name} title={TEXT.log.title(lines.length)} isOpen={isOpen} onToggle={() => setClosedIn(isOpen ? state.turn : null)}>
      {isLogLost && <p className="muted">{TEXT.log.notSaved}</p>}
      {!isLogLost && lines.length === 0 && <p className="muted">{TEXT.log.empty}</p>}
      <ol className="log">
        {lines.map(({ words, place }, i) => (
          <li key={i}>{place === null ? <p>{words}</p> : <button type="button" onClick={() => onShow(place)}>{words}</button>}</li>
        ))}
      </ol>
    </Fold>
  );
}
