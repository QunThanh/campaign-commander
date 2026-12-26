import { useContext } from 'react';
import { Icon } from '../art.tsx';
import { useKeyLabel } from '../keys.ts';
import { PreferencesContext } from '../preferences.ts';
import { GROUPS, type ShortcutId } from '../shortcuts.ts';
import { SHORTCUT_WORDS, TEXT } from '../words.ts';
import { Act, Corners } from './parts.tsx';

interface Props { /** Without running days, Space ends the turn. */
  hasTime: boolean; onExit: () => void; onClose: () => void }

/** Leaving the game, and what the mouse and the keys do. */
export function MenuPanel({ hasTime, onExit, onClose }: Props) {
  const label = useKeyLabel();
  const { preferences: { hasSound }, onPreferences } = useContext(PreferencesContext);
  const useOf = (id: ShortcutId) => (id === 'pause' && !hasTime ? SHORTCUT_WORDS.endTurn : SHORTCUT_WORDS[id]);
  const known = GROUPS.flatMap(({ shortcuts }) => shortcuts).filter((id) => hasTime || (id !== 'faster' && id !== 'slower'));
  const lines = [...TEXT.game.controls.map(([key, use]) => ({ id: use, key, use })), ...known.map((id) => ({ id, key: label(id), use: useOf(id) }))];
  return (
    <section className="notice menu-panel" role="dialog" aria-label={TEXT.game.menu}>
      <h2>{TEXT.game.menu}</h2>
      <button type="button" className="plain close" aria-label={TEXT.close} onClick={onClose}><Icon name="close" /></button>
      <dl className="facts">{lines.map(({ id, key, use }) => [<dt key={id}>{key}</dt>, <dd key={`${id}/use`}>{use}</dd>])}</dl>
      <label className="check"><input type="checkbox" checked={hasSound} onChange={() => onPreferences({ hasSound: !hasSound })} />{TEXT.settings.hasSound}</label>
      <Act name={TEXT.map.exit} note={TEXT.game.saved} icon="treasure-map" onClick={onExit} />
      <Corners />
    </section>
  );
}
