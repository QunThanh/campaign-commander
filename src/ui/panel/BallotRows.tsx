import type { Command } from '../../core/commands.ts';
import type { Game } from '../../core/game.ts';
import { useSettled } from '../settled.ts';
import { ballotWords, placeName, percentWords, TEXT } from '../words.ts';
import { Act } from './parts.tsx';

interface Props { game: Game; of: number; isLocked: boolean; onCommand: (command: Command) => void }

/** Provinces that have just voted against joining the player, and what each could be won over for in this turn. */
export function BallotRows({ game, of, isLocked, onCommand }: Props) {
  const { world, state, bundle } = game;
  const ballot = state.ballots.find((one) => one.by === state.player && one.of === of);
  // A province that is won over makes room for the next one, right under the pointer.
  const isSettled = useSettled(ballot?.open.length ?? 0);
  if (!ballot) return null;
  const isOff = isLocked || !isSettled;
  return (
    <div className="ballot" role="group" aria-label={TEXT.ballot.name}>
      <ul>
        {ballot.open.map(({ province, percent }) => {
          const { pay, pledge } = ballotWords(world, state, ballot, province);
          return (
            <li key={province} aria-label={placeName(bundle, province)}>
              <h3>{placeName(bundle, province)} <span>{TEXT.ballot.against(percentWords(percent / 100))}</span></h3>
              <div className="offers">
                <Act name={pay.name} note={pay.problem ?? undefined} icon="two-coins" isOff={isOff || pay.problem !== null} onClick={() => onCommand({ type: 'persuade', province })} />
                <Act name={pledge.name} note={pledge.problem ?? undefined} icon="hammer" isOff={isOff || pledge.problem !== null} onClick={() => onCommand({ type: 'pledge', province })} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="muted">{TEXT.ballot.otherwise(bundle.balance.vassals.annexTurns)}</p>
    </div>
  );
}
