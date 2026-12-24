import type { Game } from '../core/game.ts';
import { Act, Ask } from './panel/parts.tsx';
import { OUTCOME_WORDS, TEXT } from './words.ts';

export function GameOver({ game, onExit }: { game: Game; onExit: () => void }) {
  const { outcome, turn } = game.state;
  if (!outcome) return null;
  return (
    <Ask icon={outcome === 'won' ? 'crown' : 'cancel'} name={TEXT.game.over} role="status" title={TEXT.game[outcome]} text={OUTCOME_WORDS[outcome](turn)}>
      <Act name={TEXT.setup.back} kind="main" onClick={onExit} />
    </Ask>
  );
}
