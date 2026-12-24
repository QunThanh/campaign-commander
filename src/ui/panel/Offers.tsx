import type { Command } from '../../core/commands.ts';
import type { Game } from '../../core/game.ts';
import { TEXT } from '../words.ts';
import { Act, Ask } from './parts.tsx';

interface Props { game: Game; isLocked: boolean; onCommand: (command: Command) => void }

/** Ceasefires the player has been asked for this turn, one after the other. */
export function Offers({ game, isLocked, onCommand }: Props) {
  const { ceasefireOffers, factions } = game.state;
  const [from] = ceasefireOffers;
  if (from === undefined) return null;
  const answer = (accept: boolean) => onCommand({ type: 'answerCeasefire', from, accept });
  return (
    <Ask icon="peace-dove" name={TEXT.offers.name} role="region" title={TEXT.offers.title(factions[from]?.name ?? '?')} text={`${TEXT.offers.text} ${TEXT.offers.silence}`}>
      <Act name={TEXT.offers.refuse} isOff={isLocked} onClick={() => answer(false)} />
      <Act name={TEXT.offers.accept} kind="main" isOff={isLocked} onClick={() => answer(true)} />
    </Ask>
  );
}
