import type { Game } from '../../core/game.ts';
import type { Corps } from '../../core/state.ts';
import { disbandQuestion, TEXT } from '../words.ts';
import { Act, Ask } from './parts.tsx';

interface Props { game: Game; corps: Corps; onYes: () => void; onNo: () => void }

export function DisbandQuestion({ game, corps, onYes, onNo }: Props) {
  return (
    <Ask icon="three-friends" name={TEXT.orders.disband} {...disbandQuestion(game, corps)}>
      <Act name={TEXT.cancel} onClick={onNo} />
      <Act name={TEXT.orders.disband} kind="danger" onClick={onYes} />
    </Ask>
  );
}
