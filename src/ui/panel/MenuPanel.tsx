import { Icon } from '../art.tsx';
import { TEXT } from '../words.ts';
import { Act, Corners } from './parts.tsx';

interface Props { onExit: () => void; onClose: () => void }

/** Leaving the game, and what the mouse and the keys do. */
export function MenuPanel({ onExit, onClose }: Props) {
  return (
    <section className="notice menu-panel" role="dialog" aria-label={TEXT.game.menu}>
      <h2>{TEXT.game.menu}</h2>
      <button type="button" className="plain close" aria-label={TEXT.close} onClick={onClose}><Icon name="close" /></button>
      <dl className="facts">{TEXT.game.controls.map(([key, use]) => [<dt key={key}>{key}</dt>, <dd key={`${key}/use`}>{use}</dd>])}</dl>
      <Act name={TEXT.map.exit} note={TEXT.game.saved} icon="treasure-map" onClick={onExit} />
      <Corners />
    </section>
  );
}
