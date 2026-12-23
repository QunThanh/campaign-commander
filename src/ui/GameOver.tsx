import type { Game } from '../core/game.ts';
import { OUTCOME_WORDS, TEXT } from './words.ts';

export function GameOver({ game, onExit }: { game: Game; onExit: () => void }) {
  const { outcome, turn } = game.state;
  if (!outcome) return null;
  return (
    <section className="game-over" role="status" aria-label={TEXT.game.over}>
      <h2>{TEXT.game[outcome]}</h2>
      <p>{OUTCOME_WORDS[outcome](turn)}</p>
      <div className="buttons"><button type="button" className="primary" onClick={onExit}>{TEXT.setup.back}</button></div>
    </section>
  );
}
