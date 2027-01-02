import { useMemo, useState } from 'react';
import type { Game } from '../../core/game.ts';
import { callRows, oddsOf } from '../odds.ts';
import { gainInWar } from '../tyranny.ts';
import { TEXT, warQuestion } from '../words.ts';
import { CallRows } from './CallRows.tsx';
import { Odds } from './Odds.tsx';
import { Act, Ask } from './parts.tsx';
import { TyrannyBar } from './Tyranny.tsx';

interface Props { game: Game; on: number; isLocked: boolean; onYes: (called: number[]) => void; onNo: () => void }

/** Asks before a war: how strong both sides are, and which allies to call. Nobody is called unless the player says so. */
export function WarQuestion({ game, on, isLocked, onYes, onNo }: Props) {
  const { world, state } = game;
  const [called, setCalled] = useState<number[]>([]);
  const rows = useMemo(() => callRows(world, state, on), [on, state, world]);
  const odds = useMemo(() => oddsOf(world, state, on, called), [called, on, state, world]);
  const more = (
    <>
      <TyrannyBar game={game} faction={state.player} name={TEXT.tyranny.grows} gain={gainInWar.declared(world, state, on)} />
      <Odds game={game} on={on} odds={odds} />
      <CallRows game={game} rows={rows} called={called} isLocked={isLocked} onCalled={setCalled} />
    </>
  );
  return (
    <Ask icon="sword-clash" name={TEXT.country.war} {...warQuestion(world, state, on)} more={more}>
      <Act name={TEXT.cancel} onClick={onNo} />
      <Act name={TEXT.country.war} kind="danger" isOff={isLocked} onClick={() => onYes(called)} />
    </Ask>
  );
}
