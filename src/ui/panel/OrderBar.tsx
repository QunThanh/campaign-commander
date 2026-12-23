import { orderProblem, type Command } from '../../core/commands.ts';
import type { Game } from '../../core/game.ts';
import { menOf, type Corps } from '../../core/state.ts';
import type { SendAction } from '../../core/targets.ts';
import type { Selection } from '../selection.ts';
import { numberWords, PROBLEM_WORDS, targetHint, TEXT } from '../words.ts';

interface Props {
  game: Game;
  corps: Corps;
  action: Selection['action'];
  /** Number of provinces the chosen order could go to. */
  targets: number;
  isLocked: boolean;
  onAction: (action: Selection['action']) => void;
  onCommand: (command: Command) => void;
}

const SEND: SendAction[] = ['attack', 'move', 'bombard'];

export function OrderBar({ game, corps, action, targets, isLocked, onAction, onCommand }: Props) {
  const { world, state } = game;
  const isOff = isLocked || corps.engaged;
  const actions = SEND.filter((id) => id !== 'bombard' || world.rules.combat.hasSiege(world, corps));
  const mates = state.corps.filter((other) => orderProblem(world, state, corps, { type: 'merge', into: other.id }) === null);
  const choose = (id: Selection['action']) => onAction(action === id ? null : id);
  const send = (command: Command) => onCommand(command);

  return (
    <section className="orders" aria-label={TEXT.orders.name}>
      <h3>{TEXT.orders.title(corps.number, numberWords(menOf(corps)))}</h3>
      <div className="buttons">
        {actions.map((id) => (
          <button key={id} type="button" aria-pressed={action === id} disabled={isOff} onClick={() => choose(id)}>{TEXT.orders[id]}</button>
        ))}
        <button type="button" disabled={isOff || corps.order?.type === 'defend'} onClick={() => send({ type: 'order', corps: corps.id, order: { type: 'defend' } })}>{TEXT.orders.defend}</button>
        <button type="button" aria-pressed={action === 'merge'} disabled={isOff} onClick={() => choose('merge')}>{TEXT.orders.merge}</button>
        <button type="button" disabled={isOff} onClick={() => send({ type: 'split', corps: corps.id })}>{TEXT.orders.split}</button>
        {corps.order && <button type="button" disabled={isOff} onClick={() => send({ type: 'clearOrder', corps: corps.id })}>{TEXT.orders.clear}</button>}
      </div>
      {corps.engaged && <p className="muted">{PROBLEM_WORDS.engaged}</p>}
      {action && action !== 'merge' && <p className="hint" role="status">{targetHint(action, targets)}</p>}
      {action === 'merge' && mates.length === 0 && <p className="hint" role="status">{TEXT.orders.noMates}</p>}
      {action === 'merge' && mates.length > 0 && (
        <div className="hint">
          <p>{TEXT.orders.mergeNote}</p>
          <div className="buttons">
            {mates.map((mate) => (
              <button key={mate.id} type="button" onClick={() => send({ type: 'order', corps: corps.id, order: { type: 'merge', into: mate.id } })}>{TEXT.orders.mergeInto(mate.number)}</button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
