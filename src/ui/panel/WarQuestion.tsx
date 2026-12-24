import type { Game } from '../../core/game.ts';
import { TEXT, warQuestion } from '../words.ts';
import { Act, Ask } from './parts.tsx';

interface Props { game: Game; on: number; onYes: () => void; onNo: () => void }

export function WarQuestion({ game, on, onYes, onNo }: Props) {
  return (
    <Ask icon="sword-clash" name={TEXT.country.war} {...warQuestion(game.world, game.state, on)}>
      <Act name={TEXT.cancel} onClick={onNo} />
      <Act name={TEXT.country.war} kind="danger" onClick={onYes} />
    </Ask>
  );
}
