import type { Command } from '../../core/commands.ts';
import type { Game } from '../../core/game.ts';
import { TEXT } from '../words.ts';

interface Props { game: Game; isLocked: boolean; onCommand: (command: Command) => void }

/** Ceasefires the player has been asked for this turn. */
export function Offers({ game, isLocked, onCommand }: Props) {
  const { ceasefireOffers, factions } = game.state;
  return ceasefireOffers.map((from) => (
    <section key={from} className="question" aria-label={TEXT.offers.name}>
      <p>{TEXT.offers.question(factions[from]?.name ?? '?')}</p>
      <div className="buttons">
        <button type="button" disabled={isLocked} onClick={() => onCommand({ type: 'answerCeasefire', from, accept: true })}>{TEXT.offers.accept}</button>
        <button type="button" disabled={isLocked} onClick={() => onCommand({ type: 'answerCeasefire', from, accept: false })}>{TEXT.offers.refuse}</button>
      </div>
      <p className="muted">{TEXT.offers.silence}</p>
    </section>
  ));
}
