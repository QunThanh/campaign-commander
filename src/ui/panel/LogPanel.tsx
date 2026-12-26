import type { Game } from '../../core/game.ts';
import { Icon } from '../art.tsx';
import type { TurnLog } from '../turnLog.ts';
import { TEXT, turnWords } from '../words.ts';
import { Head, Panel } from './parts.tsx';

interface Props {
  game: Game;
  log: TurnLog;
  /** The turn this game was started or opened in. */
  startTurn: number;
  onShow: (province: number) => void;
  onClose: () => void;
}

/** What the player has heard in the last turns, under the day each of them began. */
export function LogPanel({ game, log, startTurn, onShow, onClose }: Props) {
  const { state: { turn }, bundle: { campaign: { calendar } } } = game;
  const groups = log.groups.filter(({ lines }) => lines.length > 0);
  const isLogLost = turn > 1 && turn === startTurn;
  return (
    <Panel place="list" name={TEXT.log.name}>
      <Head title={TEXT.log.name} note={TEXT.log.note} onClose={onClose} />
      {isLogLost && <p className="body muted">{TEXT.log.notSaved}</p>}
      {!isLogLost && groups.length === 0 && <p className="body muted">{TEXT.log.empty}</p>}
      {groups.map(({ turn: began, lines }) => (
        <section key={began} className="news">
          <h3>{turnWords(calendar, began)}</h3>
          <ol className="lines log">
            {lines.map(({ words, place, icon }, i) => (
              <li key={i}>
                <button type="button" disabled={place === null} onClick={() => place !== null && onShow(place)}><Icon name={icon} /><span className="grow">{words}</span></button>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </Panel>
  );
}
