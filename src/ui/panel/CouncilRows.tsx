import type { Seat } from '../../core/council.ts';
import type { Game } from '../../core/game.ts';
import { percentWords, TEXT } from '../words.ts';
import { FlagOf } from './parts.tsx';

const { council: LABEL } = TEXT;

/** How the own side is going to vote on a peace. `wait`: turns until it may vote again. Nothing without helpers, since nobody is asked then. */
export function CouncilRows({ game, seats, wait }: { game: Game; seats: readonly Seat[]; wait: number }) {
  if (seats.length < 2) return null;
  const { player, factions } = game.state;
  const { splitAfter, passAbove } = game.bundle.balance.council;
  const sayOf = ({ faction, chance }: Seat): string => {
    if (chance === null) return LABEL.agrees;
    return faction === player ? LABEL.asked : LABEL.chance(percentWords(chance));
  };
  return (
    <div className="council" role="group" aria-label={LABEL.name}>
      <h3>{LABEL.name}</h3>
      <ul>
        {seats.map((seat) => (
          <li key={seat.faction}>
            <FlagOf game={game} faction={seat.faction} />
            <span>{seat.faction === player ? LABEL.you : (factions[seat.faction]?.name ?? '?')}<small>{LABEL.weight(percentWords(seat.weight))}{seat.against > 0 && `, ${LABEL.against(seat.against)}`}</small></span>
            <b>{sayOf(seat)}</b>
          </li>
        ))}
      </ul>
      {wait > 0 && <p className="problem">{LABEL.wait(wait)}</p>}
      <p className="muted">{LABEL.how(percentWords(passAbove), splitAfter)}</p>
    </div>
  );
}
