import type { Game } from '../../core/game.ts';
import { menOf, type Corps } from '../../core/state.ts';
import { numberWords, orderWords, provinceName, TEXT } from '../words.ts';

interface Props { game: Game; corps: readonly Corps[]; onCorps: (corps: number) => void }

/** The corps that are selected together. A click on one leaves only that one selected. */
export function GroupPanel({ game, corps, onCorps }: Props) {
  const total = corps.reduce((sum, one) => sum + menOf(one), 0);
  return (
    <section className="corps" aria-label={TEXT.group.name}>
      <div>
        <h2>{TEXT.group.title(corps.length)}</h2>
        <p className="muted">{TEXT.group.note}</p>
      </div>
      <dl className="facts"><dt>{TEXT.corps.men}</dt><dd>{numberWords(total)}</dd></dl>
      <ul className="troops">
        {corps.map((one) => (
          <li key={one.id}>
            <button type="button" onClick={() => onCorps(one.id)}>
              <span>{TEXT.corps.at(one.number, provinceName(game.bundle, one.at))}<small>{orderWords(game, one)}</small></span>
              <strong>{numberWords(menOf(one))}</strong>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
