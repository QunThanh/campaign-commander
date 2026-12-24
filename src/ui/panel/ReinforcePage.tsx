import { useState, type CSSProperties } from 'react';
import type { Command } from '../../core/commands.ts';
import { booksOf } from '../../core/economy.ts';
import type { Game } from '../../core/game.ts';
import { afterReinforce, mostToJoin, reinforceProblem, type ReinforceKind } from '../../core/recruit.ts';
import type { Corps } from '../../core/state.ts';
import { Icon } from '../art.tsx';
import { joinLimitWords, kindName, numberWords, provinceName, raiseRefusal, rankAfterWords, TEXT, unitsWords, upkeepWords } from '../words.ts';
import { Face, Head, Panel, sideOf } from './parts.tsx';

interface Props { game: Game; corps: Corps; isLocked: boolean; onCommand: (command: Command) => void; onBack: () => void; onClose: () => void }

const KINDS: ReinforceKind[] = ['infantry', 'cavalry'];

/** How many men join a corps where it stands, as many as possible unless the player says otherwise, and what that changes. */
export function ReinforcePage({ game, corps, isLocked, onCommand, onBack, onClose }: Props) {
  const { world, state, bundle } = game;
  const { at } = corps;
  const limit = mostToJoin(world, state, corps, 'infantry');
  const [wanted, setWanted] = useState<number | null>(null);
  const men = wanted ?? limit.men;
  // When none can join, what stands in the way of one man is the reason.
  const asked = limit.men === 0 ? 1 : men;
  const { cloth, field, style } = sideOf(game, state.player);
  const isOff = isLocked || limit.men === 0;
  const onMen = (text: string) => setWanted(Math.max(0, Math.floor(Number(text) || 0)));

  const books = booksOf(world, state, state.player);
  const hasRanks = bundle.balance.ranks.length > 0;
  const choices = KINDS.map((kind) => {
    const problem = reinforceProblem(world, state, corps, kind, asked);
    const after = afterReinforce(world, state, corps, kind, men);
    const upkeep = after && upkeepWords(books, after.books);
    const rank = after && hasRanks ? rankAfterWords(world, corps, after.corps) : null;
    return {
      kind, problem, name: kindName(bundle, kind), price: numberWords(world.rules.economy.raiseCost(world, state, at, kind, men)),
      notes: problem ? [raiseRefusal(world, state, at, kind, asked, problem)] : [unitsWords(bundle, world.rules.recruit.units(world, state, at, kind, men)), upkeep?.text ?? '', rank && !rank.isDrop ? rank.text : ''].filter(Boolean),
      warnings: [rank?.isDrop ? rank.text : null, upkeep?.warning ?? null].filter((text) => text !== null),
    };
  });

  return (
    <Panel place="details" name={TEXT.corps.reinforce} about={corps.id}>
      <Head title={TEXT.corps.reinforce} note={TEXT.corps.at(corps.number, provinceName(bundle, at))} onBack={onBack} onClose={onClose} />
      <div className="body">
        <div className="men" style={{ '--part': `${Math.min(100, (men / Math.max(1, limit.men)) * 100)}%` } as CSSProperties}>
          <input type="range" min={1} max={Math.max(1, limit.men)} value={Math.min(men, limit.men)} aria-label={TEXT.province.menSlider} disabled={isOff} onChange={(event) => onMen(event.target.value)} />
          <input type="number" min={1} max={limit.men} value={men} aria-label={TEXT.province.men} disabled={isOff} onChange={(event) => onMen(event.target.value)} />
        </div>
        <p className="muted">{joinLimitWords(limit)} {TEXT.works.note(numberWords(state.factions[state.player]?.money ?? 0))}</p>
      </div>
      <ul className="lines" style={style}>
        {choices.map(({ kind, name, problem, price, notes, warnings }) => (
          <li key={kind}>
            <button type="button" aria-label={name} aria-description={[TEXT.province.price(price), ...notes, ...warnings].join('. ')} disabled={isLocked || problem !== null} onClick={() => onCommand({ type: 'reinforce', corps: corps.id, kind, men })}>
              <Face className="soldiers" units={world.rules.recruit.units(world, state, at, kind, Math.max(men, 1))} cloth={cloth} field={field} />
              <span className="grow">{name}{notes.map((note) => <small key={note}>{note}</small>)}{warnings.map((text) => <small key={text} className="problem">{text}</small>)}</span>
              <b className={problem === 'noMoney' ? 'price short' : 'price'}>{price}<Icon name="two-coins" /></b>
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
