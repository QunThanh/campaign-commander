import type { Game } from '../../core/game.ts';
import { mostCorps } from '../../core/recruit.ts';
import { menOf } from '../../core/state.ts';
import { Icon } from '../art.tsx';
import type { IconName } from '../icons.ts';
import { numberWords, provinceName, TEXT } from '../words.ts';
import { FlagOf } from './parts.tsx';

interface Props { game: Game; isEnding: boolean; onEndTurn: () => void; onFaction: (faction: number) => void; onMenu: () => void }

const Stat = ({ icon, name, value }: { icon: IconName; name: string; value: string }) => (
  <span className="stat" tabIndex={0} role="img" aria-label={`${name}: ${value}`} data-tip={name}><Icon name={icon} />{value}</span>
);

export function TopBar({ game, isEnding, onEndTurn, onFaction, onMenu }: Props) {
  const { world, state, bundle } = game;
  const player = state.factions[state.player];
  const own = state.corps.filter(({ faction }) => faction === state.player);
  const [provinces, people] = state.owner.reduce(([count, sum], owner, i) => (owner === state.player + 1 ? [count + 1, sum + (state.people[i] ?? 0)] : [count, sum]), [0, 0] as [number, number]);
  return (
    <>
      <header className="top-left">
        <button type="button" className="home" onClick={() => onFaction(state.player)}>
          <FlagOf game={game} faction={state.player} />
          <span><strong>{player?.name}</strong><small>{provinceName(bundle, player?.capital ?? -1)}</small></span>
        </button>
        <div className="stats">
          <Stat icon="treasure-map" name={TEXT.game.provinces} value={numberWords(provinces)} />
          <Stat icon="three-friends" name={TEXT.game.people} value={numberWords(people)} />
          <Stat icon="crossed-swords" name={TEXT.game.men} value={numberWords(own.reduce((sum, corps) => sum + menOf(corps), 0))} />
          <Stat icon="flying-flag" name={TEXT.game.corps} value={`${own.length}/${mostCorps(world, state, state.player)}`} />
        </div>
      </header>
      <div className="top-right">
        <button type="button" className="plain" aria-label={TEXT.game.menu} onClick={onMenu}><Icon name="hamburger-menu" /></button>
        <strong className="turn">{TEXT.game.turn(state.turn)}</strong>
        <button type="button" className="end" disabled={isEnding || state.outcome !== null} data-ending={isEnding} onClick={onEndTurn}>
          <span className="dial"><Icon name="hourglass" /></span>
          <span className="label">{isEnding ? TEXT.game.ending : TEXT.game.endTurn}</span>
        </button>
      </div>
    </>
  );
}
