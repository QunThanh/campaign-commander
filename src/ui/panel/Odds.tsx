import type { CSSProperties } from 'react';
import type { Game } from '../../core/game.ts';
import type { Camp, oddsOf } from '../odds.ts';
import { campWords, TEXT } from '../words.ts';

const { calls: LABEL } = TEXT;

interface Props { game: Game; on: number; by?: number; odds: ReturnType<typeof oddsOf> }

/** How strong the two sides of a war are. What is only a hope is drawn paler: allies who have not been asked or have not answered yet. */
export function Odds({ game: { state }, on, by = state.player, odds: { ours, theirs, percent } }: Props) {
  const nameOf = (faction: number) => (faction === state.player ? LABEL.you : (state.factions[faction]?.name ?? '?'));
  const pointsOf = ({ sure, maybe }: Camp) => sure + maybe;
  const all = Math.max(1, pointsOf(ours) + pointsOf(theirs));
  const wide = (points: number) => ({ flexGrow: points / all }) as CSSProperties;
  const lines = [...(by === state.player ? [] : campWords(state, by, ours)), ...campWords(state, on, theirs)];
  return (
    <div className="odds">
      <div className="two-sides" role="img" aria-label={LABEL.odds(nameOf(by), pointsOf(ours), nameOf(on), pointsOf(theirs))}>
        <p><span>{nameOf(by)}</span><b className="ours">{pointsOf(ours)}</b><b className="theirs">{pointsOf(theirs)}</b><span>{nameOf(on)}</span></p>
        <div className="scale">
          <i className="ours" style={wide(ours.sure)} /><i className="ours maybe" style={wide(ours.maybe)} />
          <i className="theirs maybe" style={wide(theirs.maybe)} /><i className="theirs" style={wide(theirs.sure)} />
        </div>
      </div>
      <p className="shares"><span>{percent}%</span><span>{100 - percent}%</span></p>
      {lines.map((line) => <p key={line} className="muted">{line}</p>)}
    </div>
  );
}
