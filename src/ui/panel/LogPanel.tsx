import type { Game } from '../../core/game.ts';
import type { TurnEvent } from '../../core/state.ts';
import { Icon } from '../art.tsx';
import type { IconName } from '../icons.ts';
import { eventWords, placeOf, TEXT } from '../words.ts';
import { Head, Panel } from './parts.tsx';

const EVENT_ICONS: Record<TurnEvent['type'], IconName> = {
  marched: 'walking-boot', clash: 'crossed-swords', assault: 'crossed-swords', bombarded: 'catapult', captured: 'flying-flag', occupied: 'flying-flag', liberated: 'flying-flag',
  chieftainJoined: 'rally-the-troops', merged: 'backup', attrition: 'flame', deserted: 'walking-boot', retreated: 'walking-boot', destroyed: 'cancel', wallRepaired: 'round-shield', built: 'hammer', assimilated: 'three-friends', riot: 'flame', seceded: 'flying-flag', calmed: 'dove', unrest: 'flame', orderCancelled: 'cancel',
  warDeclared: 'sword-clash', allianceEnded: 'cancel', effortEnded: 'shaking-hands', allied: 'shaking-hands', sworn: 'crown', vassalRefused: 'cancel', vassalRestless: 'flame', vassalLeft: 'walking-boot', becameEnemy: 'sword-clash', annexStarted: 'scroll-quill', annexStopped: 'cancel', annexed: 'rally-the-troops', ceasefireOffered: 'dove', ceasefire: 'dove', peace: 'peace-dove', eliminated: 'cancel', gameOver: 'crown',
};

interface Line { words: string; place: number | null; icon: IconName }

/** What the player hears of the last turn, and of what its own commands have caused since. */
export const logLines = (game: Game): Line[] => game.events.flatMap((event) => {
  const words = eventWords(game, event);
  return words === null ? [] : [{ words, place: placeOf(game.state, event), icon: EVENT_ICONS[event.type] }];
});

interface Props {
  game: Game;
  /** The turn this game was started or opened in. */
  startTurn: number;
  onShow: (province: number) => void;
  onClose: () => void;
}

export function LogPanel({ game, startTurn, onShow, onClose }: Props) {
  const { turn } = game.state;
  const lines = logLines(game);
  const isLogLost = turn > 1 && turn === startTurn;
  return (
    <Panel place="list" name={TEXT.log.name} about={turn}>
      <Head title={TEXT.log.name} note={TEXT.log.note} onClose={onClose} />
      {isLogLost && <p className="body muted">{TEXT.log.notSaved}</p>}
      {!isLogLost && lines.length === 0 && <p className="body muted">{TEXT.log.empty}</p>}
      <ol className="lines log">
        {lines.map(({ words, place, icon }, i) => (
          <li key={i}>
            <button type="button" disabled={place === null} onClick={() => place !== null && onShow(place)}><Icon name={icon} /><span className="grow">{words}</span></button>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
