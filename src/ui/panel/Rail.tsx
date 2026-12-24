import type { Game } from '../../core/game.ts';
import { Icon } from '../art.tsx';
import type { IconName } from '../icons.ts';
import type { ListName } from '../selection.ts';
import { TEXT } from '../words.ts';
import { logLines } from './LogPanel.tsx';

interface Props { game: Game; open: ListName | null; onList: (list: ListName) => void }

/** Opens the lists. The numbers say where something waits for the player. */
export function Rail({ game, open, onList }: Props) {
  const { state } = game;
  const idle = state.corps.filter(({ faction, order }) => faction === state.player && !order).length;
  const names = TEXT.game.listNames;
  const items: { id: ListName; icon: IconName; tip: string; count: number; isAlert?: boolean }[] = [
    { id: 'army', icon: 'rally-the-troops', tip: TEXT.game.idle(idle), count: idle },
    { id: 'countries', icon: 'shaking-hands', tip: names.countries, count: 0 },
    { id: 'wars', icon: 'sword-clash', tip: names.wars, count: state.wars.filter(({ sides }) => sides.includes(state.player)).length, isAlert: true },
    { id: 'log', icon: 'scroll-quill', tip: names.log, count: logLines(game).length },
  ];
  return (
    <nav className="rail" aria-label={TEXT.game.lists}>
      {items.map(({ id, icon, tip, count, isAlert }) => (
        <button key={id} type="button" aria-label={names[id]} aria-pressed={open === id} data-tip={tip} onClick={() => onList(id)}>
          <Icon name={icon} />
          {count > 0 && <span className={isAlert ? 'count alert' : 'count'} aria-hidden="true">{count}</span>}
        </button>
      ))}
    </nav>
  );
}
