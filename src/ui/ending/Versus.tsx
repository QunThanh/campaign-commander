import { againstHistory } from '../../core/chronicle.ts';
import type { Game } from '../../core/game.ts';
import { TEXT, versusWords } from '../words.ts';

const { ending: LABEL } = TEXT;
/** The least there is between two marks, in percent of the line: closer ones could not be read. */
const APART = 15;

interface Mark { year: number; text: string; kind: 'first' | 'you' | '' }

/** Where the marks stand, in percent, from the first year to the one after the last. */
function placesOf(marks: readonly Mark[]): number[] {
  const from = marks[0]?.year ?? 0;
  const to = Math.max(...marks.map(({ year }) => year)) + 1;
  const inOrder = marks.map((_, i) => i).sort((a, b) => (marks[a]?.year ?? 0) - (marks[b]?.year ?? 0));
  const places = marks.map(() => 0);
  let least = 0;
  for (const i of inOrder) {
    places[i] = Math.max(least, (((marks[i]?.year ?? from) - from) / (to - from)) * 100);
    least = (places[i] ?? 0) + APART;
  }
  return places;
}

/** The end of the game beside what happened in the sources. */
export function Versus({ game: { bundle: { campaign }, state } }: { game: Game }) {
  const { outcome } = state;
  const years = againstHistory(campaign, state);
  if (!years || !outcome) return null;
  const { first, history, own, gap } = years;
  const isTogether = gap === 0;
  const marks: Mark[] = [
    { year: first, text: LABEL.begin, kind: 'first' },
    ...(isTogether ? [] : [{ year: history, text: LABEL.theirs, kind: '' } as const]),
    { year: own, text: isTogether && outcome === 'won' ? LABEL.both : LABEL.own[outcome], kind: 'you' },
  ];
  const places = placesOf(marks);
  const [theirs = 0, yours = 0] = places.slice(-2);
  return (
    <section className="versus">
      <div>
        <strong>{versusWords(gap, outcome)}</strong>
        <p>{campaign.unification?.text}</p>
      </div>
      <div className="years">
        {!isTogether && <div className="gap" style={{ left: `${Math.min(theirs, yours)}%`, width: `${Math.abs(theirs - yours)}%` }} />}
        {marks.map(({ year, text, kind }, i) => <div key={text} className={`mark ${kind}`} style={{ left: `${places[i] ?? 0}%` }}><b>{year}</b><span>{text}</span></div>)}
      </div>
    </section>
  );
}
