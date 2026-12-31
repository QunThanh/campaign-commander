import type { Game } from '../../core/game.ts';
import type { CallRow } from '../odds.ts';
import { callRowWords, percentWords, TEXT } from '../words.ts';
import { FlagOf } from './parts.tsx';

const { calls: LABEL } = TEXT;

interface Props {
  game: Game;
  rows: readonly CallRow[];
  /** Those that are ticked. */
  called: readonly number[];
  isLocked: boolean;
  onCalled: (called: number[]) => void;
}

/** Allies the player can call to a war, and vassals, who come anyway. The parts of a chance show while the pointer or the focus is on it. */
export function CallRows({ game, rows, called, isLocked, onCalled }: Props) {
  if (rows.length === 0) return null;
  const { refused, retry } = game.bundle.balance.calls;
  const onToggle = (faction: number) => onCalled(called.includes(faction) ? called.filter((one) => one !== faction) : [...called, faction]);
  return (
    <div className="calls" role="group" aria-label={LABEL.name}>
      <h3>{LABEL.name}</h3>
      <ul className="demands">
        {rows.map((row) => {
          const { faction, chance, isVassal } = row;
          const name = game.state.factions[faction]?.name ?? '?';
          const { note, reasons } = callRowWords(row);
          return (
            <li key={faction}>
              <div className="vote">
                <label>
                  <input type="checkbox" checked={isVassal || called.includes(faction)} disabled={isLocked || chance === null} onChange={() => onToggle(faction)} />
                  <FlagOf game={game} faction={faction} />
                  <span>{name}<small>{note}</small></span>
                </label>
                {chance !== null && <button type="button" className="percent" aria-label={LABEL.chance(name, percentWords(chance))}>{percentWords(chance)}</button>}
              </div>
              {reasons.length > 0 && <dl className="facts">{reasons.flatMap(({ name: reason, value }) => [<dt key={reason}>{reason}</dt>, <dd key={`${reason}/value`}>{value}</dd>])}</dl>}
            </li>
          );
        })}
      </ul>
      {rows.some(({ chance }) => chance !== null) && <p className="muted">{LABEL.refused(-refused, retry)}</p>}
    </div>
  );
}
