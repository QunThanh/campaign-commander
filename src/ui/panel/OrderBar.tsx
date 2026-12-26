import type { ReactNode } from 'react';
import { orderProblem, type Command } from '../../core/commands.ts';
import type { Game } from '../../core/game.ts';
import { canCapture } from '../../core/march.ts';
import { isHome, roomIn } from '../../core/recruit.ts';
import { isSea, type Corps } from '../../core/state.ts';
import type { SendAction } from '../../core/targets.ts';
import { Icon, SiegeIcon } from '../art.tsx';
import { groupOrder, isTogether, mergeCommands } from '../group.ts';
import { useButtonKey } from '../keys.ts';
import type { Selection } from '../selection.ts';
import type { ShortcutId } from '../shortcuts.ts';
import { kindName, numberWords, PROBLEM_WORDS, targetHint, TEXT } from '../words.ts';
import { Act } from './parts.tsx';

interface Props {
  game: Game;
  /** The own corps that take the orders, at least one. */
  corps: readonly Corps[];
  action: Selection['action'];
  isLocked: boolean;
  onAction: (action: Selection['action']) => void;
  onCommands: (commands: readonly Command[]) => void;
  onDisband: () => void;
  onReinforce: () => void;
}

const SEND: SendAction[] = ['attack', 'bombard', 'move'];
export const ORDER_ICONS: Record<SendAction | 'defend' | 'merge', ReactNode> = {
  attack: <Icon name="crossed-swords" />, bombard: <SiegeIcon />, move: <Icon name="walking-boot" />, defend: <Icon name="round-shield" />, merge: <Icon name="backup" />,
};

interface OrderProps { id: ShortcutId; name: string; icon: ReactNode; isPressed?: boolean; isOff: boolean; why?: string | undefined; onClick: () => void }
function Order({ id, name, icon, isPressed, isOff, why, onClick }: OrderProps) {
  const key = useButtonKey(id, isOff, onClick);
  return <button type="button" {...key} aria-pressed={isPressed} disabled={isOff} title={isOff ? why : TEXT.keyTip(key['data-key'] ?? '')} onClick={onClick}><span className="medal">{icon}</span>{name}</button>;
}

export function OrderBar({ game, corps, action, isLocked, onAction, onCommands, onDisband, onReinforce }: Props) {
  const isGroup = corps.length > 1;
  const isApart = !isTogether(corps);
  const isEngaged = corps.every(({ engaged }) => engaged);
  const isOff = isLocked || isEngaged;
  const withEngines = corps.filter(({ engines }) => engines > 0).length;
  /** Corps with engines only fire at walls, all others only attack. */
  const canUse: Record<SendAction, boolean> = { attack: withEngines < corps.length, move: true, bombard: withEngines > 0 };
  /** Nobody who could attack has enough men for it. */
  const isTooSmall = canUse.attack && !corps.some((one) => one.engines === 0 && canCapture(game.world, one));
  const fewMen = TEXT.orders.fewMen(numberWords(game.bundle.balance.combat.captureMen));
  const merging = mergeCommands(corps);
  const siege = kindName(game.bundle, 'siege');
  const isDefending = corps.every(({ order }) => order?.type === 'defend');
  const hasOrder = corps.some(({ order }) => order);
  const [first] = corps;
  const room = first && !isGroup && isHome(game.state, game.state.player, first.at) ? roomIn(first) : null;
  const isAtSea = first !== undefined && isSea(game.state, first.at);
  const choose = (id: Selection['action']) => onAction(action === id ? null : id);
  const onMerge = () => (merging ? onCommands(merging) : choose('merge'));

  return (
    <section className="row" aria-label={TEXT.orders.name}>
      <div className="orders">
        {SEND.filter((id) => canUse[id]).map((id) => <Order key={id} id={id} name={TEXT.orders[id]} icon={ORDER_ICONS[id]} isPressed={action === id} isOff={isOff || (id === 'attack' && isTooSmall)} why={id === 'attack' && isTooSmall ? fewMen : undefined} onClick={() => choose(id)} />)}
        <Order id="defend" name={TEXT.orders.defend} icon={ORDER_ICONS.defend} isOff={isOff || isDefending} why={isDefending ? TEXT.orders.defending : undefined} onClick={() => onCommands(groupOrder(corps, { type: 'defend' }))} />
        <Order id="merge" name={TEXT.orders.merge} icon={ORDER_ICONS.merge} isPressed={action === 'merge'} isOff={isOff || (isGroup && !merging)} why={isApart ? TEXT.orders.apart : undefined} onClick={onMerge} />
        <Order id="split" name={TEXT.orders.split} icon={<Icon name="split-arrows" />} isOff={isOff || isApart} why={isApart ? TEXT.orders.apart : undefined} onClick={() => onCommands(corps.map(({ id }) => ({ type: 'split', corps: id })))} />
        <Order
          id="clear" name={TEXT.orders.clear} icon={<Icon name="cancel" />} isOff={isOff || !hasOrder} why={hasOrder ? undefined : TEXT.orders.noOrders}
          onClick={() => onCommands(corps.flatMap(({ id, order }) => (order ? [{ type: 'clearOrder', corps: id }] : [])))}
        />
      </div>
      {isEngaged && <p className="muted">{PROBLEM_WORDS.engaged}</p>}
      {isTooSmall && !isEngaged && <p className="muted">{fewMen}</p>}
      {withEngines > 0 && <p className="muted">{TEXT.orders.engines(siege)}</p>}
      {merging && withEngines > 0 && withEngines < corps.length && <p className="muted">{TEXT.orders.mergeEngines(siege)}</p>}
      {room !== null && <Act shortcut="men" name={TEXT.corps.reinforce} note={room > 0 ? TEXT.corps.reinforceNote(numberWords(room)) : PROBLEM_WORDS.fullCorps} icon="team-upgrade" isOff={isOff || room === 0} onClick={onReinforce} />}
      {!isGroup && <Act name={TEXT.orders.disband} note={isAtSea ? PROBLEM_WORDS.atSea : TEXT.orders.disbandNote} icon="three-friends" isOff={isOff || isAtSea} onClick={onDisband} />}
    </section>
  );
}

interface HintProps extends Pick<Props, 'game' | 'corps' | 'onCommands'> {
  action: SendAction | 'merge';
  /** Number of provinces the chosen order could go to. */
  targets: number;
  onCancel: () => void;
}

/** What to do next once an order is chosen. */
export function OrderHint({ game, corps, action, targets, onCommands, onCancel }: HintProps) {
  const { world, state, bundle } = game;
  const [first] = corps;
  if (!first) return null;
  if (action !== 'merge') return <div className="notice"><p role="status">{targetHint(action, targets)}</p><Act name={TEXT.cancel} onClick={onCancel} /></div>;
  const mates = state.corps.filter((other) => orderProblem(world, state, first, { type: 'merge', into: other.id }) === null);
  const isMixed = mates.some(({ engines }) => (engines > 0) !== (first.engines > 0));
  return (
    <div className="notice">
      <div className="row">
        <p role="status">{mates.length > 0 ? TEXT.orders.mergeNote : TEXT.orders.noMates}</p>
        {isMixed && <p className="muted">{TEXT.orders.mergeEngines(kindName(bundle, 'siege'))}</p>}
        <div className="chips">
          {mates.map((mate) => <Act key={mate.id} name={TEXT.orders.mergeInto(mate.number)} onClick={() => onCommands(groupOrder([first], { type: 'merge', into: mate.id }))} />)}
          <Act name={TEXT.cancel} onClick={onCancel} />
        </div>
      </div>
    </div>
  );
}
