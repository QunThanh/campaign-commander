import type { Game } from '../../core/game.ts';
import { Icon } from '../art.tsx';
import type { IconName } from '../icons.ts';
import { useButtonKey } from '../keys.ts';
import type { ListName } from '../selection.ts';
import type { TurnLog } from '../turnLog.ts';
import { TEXT } from '../words.ts';

interface ItemProps { id: ListName; icon: IconName; tip: string; count: number; isAlert?: boolean; isPressed: boolean; onClick: () => void }
function Item({ id, icon, tip, count, isAlert, isPressed, onClick }: ItemProps) {
  const key = useButtonKey(id, false, onClick);
  return (
    <button type="button" {...key} aria-label={TEXT.game.listNames[id]} aria-pressed={isPressed} data-tip={tip} onClick={onClick}>
      <Icon name={icon} />
      {count > 0 && <span className={isAlert ? 'count alert' : 'count'} aria-hidden="true">{count}</span>}
    </button>
  );
}

interface Props { game: Game; log: TurnLog; open: ListName | null; onList: (list: ListName) => void }

/** Opens the lists. The numbers say where something waits for the player. */
export function Rail({ game, log, open, onList }: Props) {
  const { state } = game;
  const idle = state.corps.filter(({ faction, order }) => faction === state.player && !order).length;
  const names = TEXT.game.listNames;
  const items: Omit<ItemProps, 'isPressed' | 'onClick'>[] = [
    { id: 'army', icon: 'rally-the-troops', tip: TEXT.game.idle(idle), count: idle },
    { id: 'countries', icon: 'shaking-hands', tip: names.countries, count: 0 },
    { id: 'wars', icon: 'sword-clash', tip: names.wars, count: state.wars.filter(({ sides }) => sides.includes(state.player)).length, isAlert: true },
    { id: 'log', icon: 'scroll-quill', tip: names.log, count: log.groups[0]?.lines.length ?? 0 },
  ];
  return (
    <nav className="rail" aria-label={TEXT.game.lists}>
      {items.map((item) => <Item key={item.id} {...item} isPressed={open === item.id} onClick={() => onList(item.id)} />)}
    </nav>
  );
}
