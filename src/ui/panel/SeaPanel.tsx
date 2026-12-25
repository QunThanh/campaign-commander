import type { Game } from '../../core/game.ts';
import { placeName, TEXT } from '../words.ts';
import { Head, Panel } from './parts.tsx';
import { Troops } from './ProvincePanel.tsx';

interface Props { game: Game; zone: number; onCorps: (corps: number) => void; onClose: () => void }

/** A sea zone: nobody holds it, so there is only who is there. */
export function SeaPanel({ game, zone, onCorps, onClose }: Props) {
  return (
    <Panel place="details" name={TEXT.sea.name} about={zone}>
      <Head title={placeName(game.bundle, zone)} note={TEXT.sea.note} onClose={onClose} />
      <div className="body">
        <div className="row">
          <h3>{TEXT.sea.troops}</h3>
          <Troops game={game} province={zone} onCorps={onCorps} />
        </div>
      </div>
    </Panel>
  );
}
