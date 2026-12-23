import { useState } from 'react';
import type { Game } from '../../core/game.ts';
import { menOf } from '../../core/state.ts';
import { numberWords, orderWords, provinceName, TEXT } from '../words.ts';
import { Fold } from './Fold.tsx';

interface Props { game: Game; selected: number | null; onCorps: (corps: number) => void }

/** All corps of the player, for finding one that is out of sight. */
export function CorpsList({ game, selected, onCorps }: Props) {
  const [isOpen, setIsOpen] = useState(true);
  const { state, bundle } = game;
  const own = state.corps.filter((corps) => corps.faction === state.player).sort((a, b) => a.number - b.number);
  return (
    <Fold name={TEXT.corps.own} title={TEXT.corps.count(own.length)} isOpen={isOpen} onToggle={() => setIsOpen(!isOpen)}>
      {own.length === 0 && <p className="muted">{TEXT.corps.none}</p>}
      <ul className="troops">
        {own.map((corps) => (
          <li key={corps.id}>
            <button type="button" aria-pressed={corps.id === selected} onClick={() => onCorps(corps.id)}>
              <span>{TEXT.corps.at(corps.number, provinceName(bundle, corps.at))}<small>{orderWords(game, corps)}</small></span>
              <strong>{numberWords(menOf(corps))}</strong>
            </button>
          </li>
        ))}
      </ul>
    </Fold>
  );
}
