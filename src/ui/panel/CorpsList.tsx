import type { Game } from '../../core/game.ts';
import { mostCorps } from '../../core/recruit.ts';
import { menOf, type Corps } from '../../core/state.ts';
import { numberWords, orderWords, provinceName, TEXT } from '../words.ts';
import { Face, Head, Panel, sideOf } from './parts.tsx';

/** Own corps as lines to choose from. */
export function CorpsLines({ game, corps, onCorps }: { game: Game; corps: readonly Corps[]; onCorps: (corps: number) => void }) {
  const { cloth, field, style } = sideOf(game, game.state.player);
  return (
    <ul className="lines" style={style}>
      {corps.map((one) => (
        <li key={one.id}>
          <button type="button" onClick={() => onCorps(one.id)}>
            <Face className="soldiers" units={one.units} hasEngines={one.engines > 0} cloth={cloth} field={field} />
            <span className="grow">{TEXT.corps.at(one.number, provinceName(game.bundle, one.at))}<small>{orderWords(game, one)}</small></span>
            <b>{numberWords(menOf(one))}</b>
          </button>
        </li>
      ))}
    </ul>
  );
}

interface Props { game: Game; onCorps: (corps: number) => void; onClose: () => void }

/** All corps of the player, for finding one that is out of sight. */
export function CorpsList({ game, onCorps, onClose }: Props) {
  const { world, state } = game;
  const own = state.corps.filter((corps) => corps.faction === state.player).sort((a, b) => a.number - b.number);
  return (
    <Panel place="list" name={TEXT.corps.own}>
      <Head title={TEXT.corps.own} note={TEXT.corps.count(own.length, mostCorps(world, state, state.player))} onClose={onClose} />
      {own.length === 0 && <p className="body muted">{TEXT.corps.none}</p>}
      <CorpsLines game={game} corps={own} onCorps={onCorps} />
    </Panel>
  );
}
