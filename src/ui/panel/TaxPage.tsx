import type { Command } from '../../core/commands.ts';
import { booksAt, taxWait } from '../../core/economy.ts';
import type { Game } from '../../core/game.ts';
import { TAX_LEVELS } from '../../core/packs/types.ts';
import { losingStability } from '../../core/stability.ts';
import { totalOf } from '../../core/rules.ts';
import { Icon } from '../art.tsx';
import { changeWords, TAX_NAMES, taxNotes, TEXT } from '../words.ts';
import { Head, Panel } from './parts.tsx';

interface Props { game: Game; isLocked: boolean; onRun: (command: Command) => void; onBack: () => void; onClose: () => void }

/** What every level of taxes would bring. One level goes for the whole country. */
export function TaxPage({ game, isLocked, onRun, onBack, onClose }: Props) {
  const { world, state } = game;
  const current = state.factions[state.player]?.taxLevel;
  return (
    <Panel place="details" name={TEXT.country.taxes}>
      <Head title={TEXT.country.taxes} note={TEXT.country.taxNote(world.bundle.balance.economy.taxTurns)} onBack={onBack} onClose={onClose} />
      <ul className="lines">
        {TAX_LEVELS.map((level) => {
          const books = booksAt(world, state, state.player, level);
          const notes = taxNotes(world, books, level, losingStability(world, state, state.player, level));
          const wait = taxWait(world, state, state.player, level);
          const why = wait > 0 ? TEXT.country.taxWait(wait) : null;
          return (
            <li key={level}>
              <button type="button" aria-label={TAX_NAMES[level]} aria-description={[...notes, ...(why ? [why] : [])].join('. ')} aria-pressed={level === current} disabled={isLocked || why !== null} onClick={() => onRun({ type: 'setTax', level })}>
                <span className="tick">{level === current && <Icon name="check" />}</span>
                <span className="grow">{TAX_NAMES[level]}{notes.map((note) => <small key={note}>{note}</small>)}{why && <small className="problem">{why}</small>}</span>
                <b className="price">{changeWords(totalOf(books))}<Icon name="two-coins" /></b>
              </button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
