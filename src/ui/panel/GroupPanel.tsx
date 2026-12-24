import type { ReactNode } from 'react';
import type { Game } from '../../core/game.ts';
import { menOf, type Corps } from '../../core/state.ts';
import { numberWords, TEXT } from '../words.ts';
import { CorpsLines } from './CorpsList.tsx';
import { CorpsBanner, Head, Panel } from './parts.tsx';

interface Props { game: Game; corps: readonly Corps[]; onCorps: (corps: number) => void; onClose: () => void; children?: ReactNode }

/** The corps that are selected together. A click on one leaves only that one selected; their orders are the children. */
export function GroupPanel({ game, corps, onCorps, onClose, children }: Props) {
  const [first] = corps;
  if (!first) return null;
  const total = corps.reduce((sum, one) => sum + menOf(one), 0);
  return (
    <Panel place="details" name={TEXT.group.name} foot={children}>
      <Head title={TEXT.group.title(corps.length)} note={TEXT.group.total(numberWords(total))} banner={<CorpsBanner game={game} corps={first} />} onClose={onClose} />
      <CorpsLines game={game} corps={corps} onCorps={onCorps} />
    </Panel>
  );
}
