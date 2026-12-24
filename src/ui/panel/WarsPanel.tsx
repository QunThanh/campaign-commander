import type { Game } from '../../core/game.ts';
import { Icon } from '../art.tsx';
import { percentWords, TEXT } from '../words.ts';
import { Bar } from './Bar.tsx';
import { FlagOf, Head, Panel } from './parts.tsx';

interface Props { game: Game; onFaction: (faction: number) => void; onClose: () => void }

/** The player's own wars, and how far each side has come. */
export function WarsPanel({ game, onFaction, onClose }: Props) {
  const { world, state, bundle } = game;
  const wars = state.wars.filter(({ sides }) => sides.includes(state.player));
  const { demandAt } = bundle.balance.peace;
  const marks = [{ at: demandAt, name: TEXT.wars.enough }];

  return (
    <Panel place="list" name={TEXT.wars.name}>
      <Head title={TEXT.wars.name} note={wars.length > 0 && TEXT.wars.note(percentWords(demandAt))} onClose={onClose} />
      {wars.length === 0 && <p className="body muted">{TEXT.wars.none}</p>}
      <ul className="lines">
        {wars.map((war) => {
          const other = war.sides[0] === state.player ? war.sides[1] : war.sides[0];
          const [ours, theirs] = [state.player, other].map((side) => world.rules.peace.score(world, state, war, side).progress) as [number, number];
          return (
            <li key={other}>
              <button type="button" onClick={() => onFaction(other)}>
                <FlagOf game={game} faction={other} />
                <span className="grow">{state.factions[other]?.name}<small>{TEXT.wars.since(war.since)}</small></span>
                <Icon name="next" />
              </button>
              <div className="body">
                <Bar name={TEXT.wars.ours} value={ours} text={percentWords(ours)} marks={marks} />
                <Bar name={TEXT.wars.theirs} value={theirs} text={percentWords(theirs)} marks={marks} isBad />
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
