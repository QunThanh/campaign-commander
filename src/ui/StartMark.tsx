import { START_LEVELS, startLevel } from '../core/starts.ts';
import { START_WORDS, TEXT } from './words.ts';

/** How hard a beginning is, as small bars and a word. Nothing when it was not measured. The number itself is too rough to be shown. */
export function StartMark({ wins, isShort = false }: { wins: number | null; isShort?: boolean }) {
  if (wins === null) return null;
  const level = START_LEVELS.indexOf(startLevel(wins));
  const name = START_WORDS[startLevel(wins)];
  return (
    <span className={`start s${level + 1}`} title={TEXT.setup.measured}>
      <i aria-hidden="true">{START_LEVELS.map((one, i) => <b key={one} className={i <= level ? 'on' : ''} />)}</i>
      {isShort ? name : TEXT.setup.beginning(name)}
    </span>
  );
}
