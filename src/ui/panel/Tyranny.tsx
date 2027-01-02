import type { CSSProperties } from 'react';
import type { Game } from '../../core/game.ts';
import { Icon } from '../art.tsx';
import { tyrannyOf, type Tone } from '../tyranny.ts';
import { pointWords, TEXT, tyrannyPercent, tyrannyWords, type PartyRow } from '../words.ts';
import { FlagOf } from './parts.tsx';

const { tyranny: LABEL } = TEXT;
const FILLS: Record<Tone, string> = { calm: 'fill calm', warm: 'fill warm', hot: 'fill bad' };

/** How resented the player is, in the top bar. Pointing at it shows what has changed it, and what comes at which value. */
export function TyrannyStat({ game }: { game: Game }) {
  const { world, state, events } = game;
  const view = tyrannyOf(world, state, state.player);
  if (!view) return null;
  const { value, lines, steps, calm } = tyrannyWords(world, state, view, events);
  const label = [`${LABEL.name}: ${value}`, ...lines.map((line) => line.join(' ')), ...steps.map(({ text, at }) => `${text} ${at}`), calm.join(' ')].join('. ');
  return (
    <span className={`stat tyrant ${view.tone}`} style={{ '--at': `${view.value}%` } as CSSProperties} tabIndex={0} role="img" aria-label={label}>
      <Icon name="crown" />{value}
      <span className="purse">
        <span className="title">{LABEL.name} {value}</span>
        {lines.map(([name, change]) => <span key={name}><span>{name}</span><b className={change.startsWith('+') ? 'bad' : undefined}>{change}</b></span>)}
        <hr />
        {steps.map(({ text, at, isNow }) => <span key={text} className={isNow ? 'step now' : 'step'}><span>{text}</span><b>{at}</b></span>)}
        <hr />
        <span className="step"><span>{calm[0]}</span><b>{calm[1]}</b></span>
      </span>
    </span>
  );
}

/** The bar of a country in a panel or a question. `gain` is drawn hatched behind it: what something the player thinks of would add. */
export function TyrannyBar({ game: { world, state }, faction, name = LABEL.name, gain = 0 }: { game: Game; faction: number; name?: string; gain?: number }) {
  const view = tyrannyOf(world, state, faction, gain);
  if (!view) return null;
  const { value, more, tone, marks: [resentedAt, warnAt] } = view;
  const text = more > 0 ? LABEL.gain(tyrannyPercent(value), tyrannyPercent(value + more), pointWords(more)) : tyrannyPercent(value);
  return (
    <div className="bar">
      <p><span>{name}</span><strong className={more > 0 ? 'gain' : undefined}>{text}</strong></p>
      <div className="track" role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={text}>
        <i className={FILLS[tone]} style={{ left: 0, width: `${value}%` }} />
        {more > 0 && <i className="fill more" style={{ left: `${value}%`, width: `${more}%` }} />}
        <i className="mark" title={LABEL.resented} style={{ left: `${resentedAt}%` }} />
        <i className="mark" title={LABEL.warned} style={{ left: `${warnAt}%` }} />
      </div>
    </div>
  );
}

/** Who goes to war together, or could. */
export function Party({ game, title, rows }: { game: Game; title?: string | undefined; rows: readonly PartyRow[] }) {
  return (
    <>
      {title && <p className="muted">{title}</p>}
      <ul className="party">
        {rows.map(({ faction, name, note }) => <li key={faction}><FlagOf game={game} faction={faction} /><span>{name}<small>{note}</small></span></li>)}
      </ul>
    </>
  );
}
