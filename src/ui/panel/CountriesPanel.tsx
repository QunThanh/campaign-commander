import { allied, warBetween } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import { numberWords, opinionWords, TEXT } from '../words.ts';
import { FlagOf, Head, Panel } from './parts.tsx';

interface Props { game: Game; onFaction: (faction: number) => void; onClose: () => void }

/** All other countries: enemies first, then allies. */
export function CountriesPanel({ game, onFaction, onClose }: Props) {
  const { world, state } = game;
  const { player } = state;
  const sizes = new Map<number, number>();
  for (const owner of state.owner) sizes.set(owner - 1, (sizes.get(owner - 1) ?? 0) + 1);
  const placeOf = (index: number) => {
    if (warBetween(state, player, index)) return 0;
    return allied(state, player, index) ? 1 : 2;
  };
  const others = state.factions.flatMap(({ name, alive }, index) => (alive && index !== player ? [{ name, index }] : [])).sort((a, b) => placeOf(a.index) - placeOf(b.index));
  const { countries } = TEXT.game.listNames;
  return (
    <Panel place="list" name={countries}>
      <Head title={countries} note={TEXT.country.note} onClose={onClose} />
      <ul className="lines">
        {others.map(({ name, index }) => {
          const { value, label } = opinionWords(world, state, index);
          return (
            <li key={index}>
              <button type="button" onClick={() => onFaction(index)}>
                <FlagOf game={game} faction={index} />
                <span className="grow">{name}<small>{TEXT.country.summary(sizes.get(index) ?? 0, label)}</small></span>
                <b>{numberWords(value)}</b>
              </button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
