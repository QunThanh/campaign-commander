import type { Game } from '../../core/game.ts';
import type { Part } from '../demand.ts';
import { pointWords, TEXT } from '../words.ts';
import { FlagOf } from './parts.tsx';

interface Props { game: Game; parts: readonly Part[]; tab: number; onTab: (faction: number) => void }

/** Whose part of the land is chosen, the player first. Nothing when there is nobody to share with. */
export function ShareTabs({ game, parts, tab, onTab }: Props) {
  if (parts.length < 2) return null;
  const { player, factions } = game.state;
  return (
    <div className="shares-of" role="group" aria-label={TEXT.peace.parts}>
      {parts.map(({ faction, points, problem }) => (
        <button key={faction} type="button" className={problem ? 'bad' : undefined} aria-pressed={faction === tab} onClick={() => onTab(faction)}>
          <FlagOf game={game} faction={faction} />
          <span>{faction === player ? TEXT.council.you : (factions[faction]?.name ?? '?')}<small>{TEXT.peace.pointsOf(pointWords(points))}</small></span>
        </button>
      ))}
    </div>
  );
}
