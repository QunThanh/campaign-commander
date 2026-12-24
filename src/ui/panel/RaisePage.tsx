import { useState, type CSSProperties } from 'react';
import type { Command } from '../../core/commands.ts';
import type { Game } from '../../core/game.ts';
import { raiseProblem } from '../../core/recruit.ts';
import type { CorpsKind } from '../../core/state.ts';
import { Icon } from '../art.tsx';
import { kindName, numberWords, PROBLEM_WORDS, provinceName, TEXT, unitsWords } from '../words.ts';
import { Face, Head, Panel, sideOf } from './parts.tsx';

interface Props { game: Game; province: number; isLocked: boolean; onCommand: (command: Command) => void; onBack: () => void; onClose: () => void }

const KINDS: CorpsKind[] = ['infantry', 'cavalry', 'siege'];

/** How many men to call up, all of them unless the player says otherwise, and into what kind of corps. */
export function RaisePage({ game, province, isLocked, onCommand, onBack, onClose }: Props) {
  const { world, state, bundle } = game;
  const { available, units, engines } = world.rules.recruit;
  const most = available(world, state, province);
  /** Null stands for everybody there is. */
  const [wanted, setWanted] = useState<number | null>(null);
  const men = wanted ?? most;
  const { cloth, field, style } = sideOf(game, state.player);
  const isOff = isLocked || most === 0;
  const onMen = (text: string) => setWanted(Math.max(0, Math.floor(Number(text) || 0)));

  const noteOf = (kind: CorpsKind): string => {
    const problem = raiseProblem(world, state, state.player, province, kind, men);
    if (problem === 'tooFewPeople' && kind === 'siege' && men <= most) return TEXT.province.perEngine(numberWords(bundle.balance.combat.menPerEngine));
    if (problem) return PROBLEM_WORDS[problem];
    const words = unitsWords(bundle, units(world, state, province, kind, men));
    return kind === 'siege' ? TEXT.province.withEngines(words, engines(world, kind, men), kindName(bundle, kind)) : words;
  };
  /** Soldiers of this kind, however many the player wants now. */
  const lookOf = (kind: CorpsKind) => units(world, state, province, kind, Math.max(men, bundle.balance.combat.menPerEngine));

  return (
    <Panel place="details" name={TEXT.province.raise} about={province}>
      <Head title={TEXT.province.raise} note={TEXT.province.raiseHint(provinceName(bundle, province), numberWords(most))} onBack={onBack} onClose={onClose} />
      <div className="body">
        <div className="men" style={{ '--part': `${Math.min(100, (men / Math.max(1, most)) * 100)}%` } as CSSProperties}>
          <input type="range" min={1} max={Math.max(1, most)} value={Math.min(men, most)} aria-label={TEXT.province.menSlider} disabled={isOff} onChange={(event) => onMen(event.target.value)} />
          <input type="number" min={1} max={most} value={men} aria-label={TEXT.province.men} disabled={isOff} onChange={(event) => onMen(event.target.value)} />
        </div>
        <p className="muted">{TEXT.province.raiseNote}</p>
      </div>
      <ul className="lines" style={style}>
        {KINDS.map((kind) => (
          <li key={kind}>
            <button type="button" aria-label={kindName(bundle, kind)} aria-description={noteOf(kind)} disabled={isLocked || raiseProblem(world, state, state.player, province, kind, men) !== null} onClick={() => onCommand({ type: 'raise', province, kind, men })}>
              <Face className="soldiers" units={lookOf(kind)} hasEngines={kind === 'siege'} cloth={cloth} field={field} />
              <span className="grow">{kindName(bundle, kind)}<small>{noteOf(kind)}</small></span>
              <Icon name="next" />
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
