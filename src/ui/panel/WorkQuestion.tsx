import type { Game } from '../../core/game.ts';
import { cancelQuestion, TEXT } from '../words.ts';
import { Act } from './parts.tsx';

interface Props { game: Game; province: number; isLocked: boolean; onYes: () => void; onNo: () => void }

/** Whether to give up what has been worked on for some turns: not all of the money comes back. */
export function WorkQuestion({ game, province, isLocked, onYes, onNo }: Props) {
  const work = game.state.works[province];
  if (!work) return null;
  return (
    <div className="question" role="alertdialog" aria-label={TEXT.works.cancel}>
      <p>{cancelQuestion(game.bundle, province, work)}</p>
      <div className="buttons">
        <Act name={TEXT.works.keep} onClick={onNo} />
        <Act name={TEXT.works.cancel} kind="danger" isOff={isLocked} onClick={onYes} />
      </div>
    </div>
  );
}
