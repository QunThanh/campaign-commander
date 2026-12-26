import { Fragment } from 'react';
import { allied, lordOf, relationOf } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import { numberWords, opinionWords, realmLineWords, TEXT } from '../words.ts';
import { FlagOf, Head, Panel } from './parts.tsx';

interface Props { game: Game; onFaction: (faction: number) => void; onClose: () => void }

/** All other countries: enemies first, then allies, then vassals. */
export function CountriesPanel({ game, onFaction, onClose }: Props) {
  const { world, state } = game;
  const { player } = state;
  const sizes = new Map<number, number>();
  for (const owner of state.owner) sizes.set(owner - 1, (sizes.get(owner - 1) ?? 0) + 1);
  const placeOf = (index: number) => {
    if (relationOf(state, index) === 'enemy') return 0;
    if (allied(state, player, index)) return 1;
    return lordOf(state, index) === player ? 2 : 3;
  };
  const others = state.factions.flatMap(({ name, alive }, index) => (alive && index !== player ? [{ name, index }] : [])).sort((a, b) => placeOf(a.index) - placeOf(b.index));
  const { countries } = TEXT.game.listNames;
  return (
    <Panel place="list" name={countries}>
      <Head title={countries} note={TEXT.country.note} onClose={onClose} />
      <ul className="lines">
        {others.map(({ name, index }) => {
          const { value, label } = opinionWords(world, state, index);
          const lines = realmLineWords(world, state, index);
          return (
            <li key={index}>
              <button type="button" onClick={() => onFaction(index)}>
                <FlagOf game={game} faction={index} />
                <span className="grow">{name}<small>{TEXT.country.summary(sizes.get(index) ?? 0, label)}{lines.map(({ short, isBad }) => <Fragment key={short}>, <span className={isBad ? 'problem' : undefined}>{short}</span></Fragment>)}</small></span>
                <b>{numberWords(value)}</b>
              </button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
