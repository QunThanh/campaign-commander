import type { Game } from '../../core/game.ts';
import { TEXT, warQuestion } from '../words.ts';

interface Props { game: Game; on: number; onYes: () => void; onNo: () => void }

export function WarQuestion({ game, on, onYes, onNo }: Props) {
  return (
    <div className="question" role="alertdialog" aria-label={TEXT.country.war}>
      <p>{warQuestion(game.world, game.state, on)}</p>
      <div className="buttons">
        <button type="button" className="danger" onClick={onYes}>{TEXT.country.war}</button>
        <button type="button" onClick={onNo}>{TEXT.cancel}</button>
      </div>
    </div>
  );
}
