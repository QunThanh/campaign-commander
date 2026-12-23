import { useState } from 'react';
import type { Game } from '../../core/game.ts';
import { percentWords, TEXT } from '../words.ts';
import { Bar } from './Bar.tsx';
import { Fold } from './Fold.tsx';

interface Props { game: Game; onFaction: (faction: number) => void }

/** The player's own wars, and how far each side has come. */
export function WarsPanel({ game, onFaction }: Props) {
  const [isOpen, setIsOpen] = useState(true);
  const { world, state, bundle } = game;
  const wars = state.wars.filter(({ sides }) => sides.includes(state.player));
  if (wars.length === 0) return null;
  const { demandAt } = bundle.balance.peace;
  const marks = [{ at: demandAt, name: TEXT.wars.enough }];

  return (
    <Fold name={TEXT.wars.name} title={TEXT.wars.title(wars.length)} isOpen={isOpen} onToggle={() => setIsOpen(!isOpen)}>
      <ul className="troops">
        {wars.map((war) => {
          const other = war.sides[0] === state.player ? war.sides[1] : war.sides[0];
          const [ours, theirs] = [state.player, other].map((side) => world.rules.peace.score(world, state, war, side).progress) as [number, number];
          return (
            <li key={other} className="war">
              <button type="button" onClick={() => onFaction(other)}><i style={{ background: state.factions[other]?.color }} /><span>{state.factions[other]?.name}</span><small>{TEXT.wars.since(war.since)}</small></button>
              <Bar name={TEXT.wars.ours} value={ours} text={percentWords(ours)} marks={marks} />
              <Bar name={TEXT.wars.theirs} value={theirs} text={percentWords(theirs)} marks={marks} />
            </li>
          );
        })}
      </ul>
      <p className="muted">{TEXT.wars.note(percentWords(demandAt))}</p>
    </Fold>
  );
}
