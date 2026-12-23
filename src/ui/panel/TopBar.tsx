import type { Game } from '../../core/game.ts';
import { TEXT } from '../words.ts';

interface Props { game: Game; isEnding: boolean; hasFailed: boolean; onEndTurn: () => void }

export function TopBar({ game, isEnding, hasFailed, onEndTurn }: Props) {
  const { state } = game;
  const player = state.factions[state.player];
  return (
    <header className="top-bar">
      <p className="turn">
        <strong>{TEXT.game.turn(state.turn)}</strong>
        <span className="owner"><i style={{ background: player?.color }} />{player?.name}</span>
      </p>
      <button type="button" className="primary" disabled={isEnding || state.outcome !== null} onClick={onEndTurn}>{isEnding ? TEXT.game.ending : TEXT.game.endTurn}</button>
      {hasFailed && <p className="problem" role="alert">{TEXT.game.turnFailed}</p>}
    </header>
  );
}
