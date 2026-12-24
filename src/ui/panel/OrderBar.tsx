import { orderProblem, type Command } from '../../core/commands.ts';
import type { Game } from '../../core/game.ts';
import { menOf, type Corps } from '../../core/state.ts';
import type { SendAction } from '../../core/targets.ts';
import { groupOrder, isTogether, mergeCommands } from '../group.ts';
import type { Selection } from '../selection.ts';
import { kindName, numberWords, PROBLEM_WORDS, targetHint, TEXT } from '../words.ts';

interface Props {
  game: Game;
  /** The own corps that take the orders, at least one. */
  corps: readonly Corps[];
  action: Selection['action'];
  /** Number of provinces the chosen order could go to. */
  targets: number;
  isLocked: boolean;
  onAction: (action: Selection['action']) => void;
  onCommands: (commands: readonly Command[]) => void;
}

const SEND: SendAction[] = ['attack', 'move', 'bombard'];

export function OrderBar({ game, corps, action, targets, isLocked, onAction, onCommands }: Props) {
  const { world, state } = game;
  const [first] = corps;
  if (!first) return null;
  const isGroup = corps.length > 1;
  const isApart = !isTogether(corps);
  const isEngaged = corps.every(({ engaged }) => engaged);
  const isOff = isLocked || isEngaged;
  const men = corps.reduce((sum, one) => sum + menOf(one), 0);
  const withEngines = corps.filter(({ engines }) => engines > 0).length;
  /** Corps with engines only fire at walls, all others only attack. */
  const canUse: Record<SendAction, boolean> = { attack: withEngines < corps.length, move: true, bombard: withEngines > 0 };
  const actions = SEND.filter((id) => canUse[id]);
  const mates = isGroup ? [] : state.corps.filter((other) => orderProblem(world, state, first, { type: 'merge', into: other.id }) === null);
  const merging = mergeCommands(corps);
  const choose = (id: Selection['action']) => onAction(action === id ? null : id);
  const onMerge = () => (merging ? onCommands(merging) : choose('merge'));

  return (
    <section className="orders" aria-label={TEXT.orders.name}>
      <h3>{isGroup ? TEXT.orders.groupTitle(corps.length, numberWords(men)) : TEXT.orders.title(first.number, numberWords(men))}</h3>
      <div className="buttons">
        {actions.map((id) => (
          <button key={id} type="button" aria-pressed={action === id} disabled={isOff} onClick={() => choose(id)}>{TEXT.orders[id]}</button>
        ))}
        <button type="button" disabled={isOff || corps.every(({ order }) => order?.type === 'defend')} onClick={() => onCommands(groupOrder(corps, { type: 'defend' }))}>{TEXT.orders.defend}</button>
        <button type="button" aria-pressed={action === 'merge'} disabled={isOff || (isGroup && !merging)} onClick={onMerge}>{TEXT.orders.merge}</button>
        <button type="button" disabled={isOff || isApart} onClick={() => onCommands(corps.map(({ id }) => ({ type: 'split', corps: id })))}>{TEXT.orders.split}</button>
        {corps.some(({ order }) => order) && (
          <button type="button" disabled={isOff} onClick={() => onCommands(corps.flatMap(({ id, order }) => (order ? [{ type: 'clearOrder', corps: id }] : [])))}>{TEXT.orders.clear}</button>
        )}
      </div>
      {isEngaged && <p className="muted">{PROBLEM_WORDS.engaged}</p>}
      {withEngines > 0 && <p className="muted">{TEXT.orders.engines(kindName(game.bundle, 'siege'))}</p>}
      {merging && withEngines > 0 && withEngines < corps.length && <p className="muted">{TEXT.orders.mergeEngines(kindName(game.bundle, 'siege'))}</p>}
      {isApart && <p className="muted">{TEXT.orders.apart}</p>}
      {action && action !== 'merge' && <p className="hint" role="status">{targetHint(action, targets)}</p>}
      {action === 'merge' && mates.length === 0 && <p className="hint" role="status">{TEXT.orders.noMates}</p>}
      {action === 'merge' && mates.length > 0 && (
        <div className="hint">
          <p>{TEXT.orders.mergeNote}</p>
          {mates.some(({ engines }) => (engines > 0) !== (withEngines > 0)) && <p>{TEXT.orders.mergeEngines(kindName(game.bundle, 'siege'))}</p>}
          <div className="buttons">
            {mates.map((mate) => (
              <button key={mate.id} type="button" onClick={() => onCommands(groupOrder([first], { type: 'merge', into: mate.id }))}>{TEXT.orders.mergeInto(mate.number)}</button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
