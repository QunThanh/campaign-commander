import { booksOf, type Books } from '../../core/economy.ts';
import type { Game } from '../../core/game.ts';
import { mostCorps } from '../../core/recruit.ts';
import { menOf } from '../../core/state.ts';
import { Icon } from '../art.tsx';
import type { IconName } from '../icons.ts';
import { useButtonKey } from '../keys.ts';
import type { RunningClock } from '../runningClock.ts';
import { moneyWords, numberWords, placeName, TEXT, ticketWords } from '../words.ts';
import { FlagOf } from './parts.tsx';
import { Today } from './TimeBar.tsx';
import { TyrannyStat } from './Tyranny.tsx';

interface Props { game: Game; clock: RunningClock | null; isEnding: boolean; onEndTurn: () => void; /** Opens the page of the own country, or closes it. */
  onCountry: () => void; onMenu: () => void }

const Stat = ({ icon, name, value, note, isExtra = false }: { icon: IconName; name: string; value: string; note?: string; isExtra?: boolean }) => (
  <span className={isExtra ? 'stat extra' : 'stat'} tabIndex={0} role="img" aria-label={[`${name}: ${value}`, ...(note ? [note] : [])].join('. ')} data-tip={note ? `${name}. ${note}` : name}><Icon name={icon} />{value}</span>
);

/** The treasury; pointing at it shows where the money comes from and goes. */
function Treasury({ books }: { books: Books }) {
  const { value, lines, warning } = moneyWords(books);
  const label = [`${TEXT.game.money}: ${value}`, ...lines.map((line) => line.join(' ')), ...(warning ? [warning] : [])].join('. ');
  return (
    <span className={warning || books.money < 0 ? 'stat money short' : 'stat money'} tabIndex={0} role="img" aria-label={label}>
      <Icon name="two-coins" />{value}
      <span className="purse">
        {lines.map(([name, change]) => <span key={name}><span>{name}</span><b>{change}</b></span>)}
        {warning && <em>{warning}</em>}
      </span>
    </span>
  );
}

export function TopBar({ game, clock, isEnding, onEndTurn, onCountry, onMenu }: Props) {
  const { world, state, bundle } = game;
  const { calendar } = bundle.campaign;
  const player = state.factions[state.player];
  const isOver = isEnding || state.outcome !== null;
  const endKey = useButtonKey('endTurn', isOver, onEndTurn);
  const countryKey = useButtonKey('country', false, onCountry);
  const own = state.corps.filter(({ faction }) => faction === state.player);
  const [provinces, people] = state.owner.reduce(([count, sum], owner, i) => (owner === state.player + 1 ? [count + 1, sum + (state.people[i] ?? 0)] : [count, sum]), [0, 0] as [number, number]);
  return (
    <>
      <header className="top-left">
        <button type="button" {...countryKey} className="home" aria-label={player?.name} onClick={onCountry}>
          <FlagOf game={game} faction={state.player} />
          <span><strong>{player?.name}</strong><small>{placeName(bundle, player?.capital ?? -1)}</small></span>
        </button>
        <div className="stats">
          <Treasury books={booksOf(world, state, state.player)} />
          <Stat icon="treasure-map" name={TEXT.game.provinces} value={numberWords(provinces)} />
          <Stat icon="three-friends" name={TEXT.game.people} value={numberWords(people)} isExtra />
          <Stat icon="crossed-swords" name={TEXT.game.men} value={numberWords(own.reduce((sum, corps) => sum + menOf(corps), 0))} />
          <Stat icon="flying-flag" name={TEXT.game.corps} value={`${own.length}/${mostCorps(world, state, state.player)}`} />
          <Stat icon="scroll-quill" name={TEXT.game.tickets} {...ticketWords(world, state)} />
          <TyrannyStat game={game} />
        </div>
      </header>
      <div className="top-right">
        <button type="button" className="plain" aria-label={TEXT.game.menu} onClick={onMenu}><Icon name="hamburger-menu" /></button>
        <strong className="turn">{calendar && <Today calendar={calendar} turn={state.turn} clock={clock} />}<span>{TEXT.game.turn(state.turn)}</span></strong>
        <button type="button" {...endKey} className="end" title={TEXT.keyTip(endKey['data-key'] ?? '')} disabled={isOver} data-ending={isEnding} onClick={onEndTurn}>
          <span className="dial"><Icon name="hourglass" /></span>
          <span className="label">{isEnding ? TEXT.game.ending : TEXT.game.endTurn}</span>
        </button>
      </div>
    </>
  );
}
