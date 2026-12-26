import { useEffect, useState } from 'react';
import { codeOf, hasModifier } from './keys.ts';
import { assign, DEFAULT_KEYS, GROUPS, keyProblem, type ShortcutId, type Shortcuts } from './shortcuts.ts';
import { keyWords, SHORTCUT_WORDS, TEXT } from './words.ts';

interface Props { shortcuts: Shortcuts; onChange: (all: Shortcuts) => void; onBack: () => void }

/** Which key does what: click a key, then press another one. */
export function SettingsScreen({ shortcuts, onChange, onBack }: Props) {
  /** The action that waits for its new key. */
  const [waiting, setWaiting] = useState<ShortcutId | null>(null);
  const [note, setNote] = useState<{ id: ShortcutId; text: string } | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || hasModifier(event)) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setNote(null);
        return waiting ? setWaiting(null) : onBack();
      }
      if (!waiting) return;
      // Neither a click on the button that has the focus nor a jump to the next one.
      event.preventDefault();
      const code = codeOf(event);
      const problem = keyProblem(code);
      if (problem) return setNote({ id: waiting, text: TEXT.settings.problems[problem] });
      const { all, swapped } = assign(shortcuts, waiting, code);
      setNote(swapped && { id: waiting, text: TEXT.settings.swapped(SHORTCUT_WORDS[swapped]) });
      setWaiting(null);
      onChange(all);
    };
    addEventListener('keydown', onKeyDown);
    return () => removeEventListener('keydown', onKeyDown);
  });

  const onKey = (id: ShortcutId) => {
    setNote(null);
    setWaiting(id);
  };
  const onDefault = () => {
    setNote(null);
    setWaiting(null);
    onChange({ ...DEFAULT_KEYS });
  };
  const renderRow = (id: ShortcutId) => {
    const isWaiting = waiting === id;
    const key = isWaiting ? TEXT.settings.press : keyWords(shortcuts[id]);
    return (
      <li key={id}>
        <span>{SHORTCUT_WORDS[id]}</span>
        <button type="button" className="key" aria-label={`${SHORTCUT_WORDS[id]}: ${key}`} data-waiting={isWaiting} onClick={() => onKey(id)} onBlur={() => isWaiting && setWaiting(null)}>{key}</button>
        {note?.id === id && <p role="status">{note.text}</p>}
      </li>
    );
  };
  return (
    <main className="setup settings" aria-label={TEXT.settings.name}>
      <header>
        <div><h1>{TEXT.settings.name}</h1><p>{TEXT.settings.help}</p></div>
        <div className="buttons">
          <button type="button" onClick={onDefault}>{TEXT.settings.reset}</button>
          <button type="button" className="primary" onClick={onBack}>{TEXT.back}</button>
        </div>
      </header>
      <div className="keys"><div>
        {GROUPS.map(({ id, shortcuts: ids }) => <section key={id}><h2>{TEXT.settings.groups[id]}</h2><ul>{ids.map(renderRow)}</ul></section>)}
      </div></div>
    </main>
  );
}
