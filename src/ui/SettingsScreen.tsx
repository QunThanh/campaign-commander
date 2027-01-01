import { useContext, useEffect, useState } from 'react';
import { codeOf, hasModifier } from './keys.ts';
import { PreferencesContext } from './preferences.ts';
import { assign, DEFAULT_KEYS, GROUPS, keyProblem, type ShortcutId, type Shortcuts } from './shortcuts.ts';
import { OPTIONAL_SCENES, type OptionalScene } from './stops.ts';
import { SCROLL_DEVICES } from './wheel.ts';
import { keyWords, SHORTCUT_WORDS, STOP_NAMES, TEXT } from './words.ts';

interface Props { shortcuts: Shortcuts; onChange: (all: Shortcuts) => void; onBack: () => void }

/** What stops the time, and which key does what: click a key, then press another one. */
export function SettingsScreen({ shortcuts, onChange, onBack }: Props) {
  const { preferences: { hasSound, skipped, scroll }, onPreferences } = useContext(PreferencesContext);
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
  const onStop = (scene: OptionalScene) => onPreferences({ skipped: skipped.includes(scene) ? skipped.filter((one) => one !== scene) : [...skipped, scene] });
  const renderStop = (scene: OptionalScene) => (
    <li key={scene}><label className="check"><input type="checkbox" checked={!skipped.includes(scene)} onChange={() => onStop(scene)} />{STOP_NAMES[scene]}</label></li>
  );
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
        <h1>{TEXT.settings.name}</h1>
        <div className="buttons">
          <button type="button" className="primary" onClick={onBack}>{TEXT.back}</button>
        </div>
      </header>
      <div className="choices">
        <section aria-labelledby="settings-sound">
          <div className="title"><h2 id="settings-sound">{TEXT.settings.sound}</h2></div>
          <label className="check"><input type="checkbox" checked={hasSound} onChange={() => onPreferences({ hasSound: !hasSound })} />{TEXT.settings.hasSound}</label>
        </section>
        <section aria-labelledby="settings-scroll">
          <div className="title"><div><h2 id="settings-scroll">{TEXT.settings.scroll}</h2><p className="muted">{TEXT.settings.scrollHelp}</p></div></div>
          {SCROLL_DEVICES.map((device) => (
            <label key={device} className="check"><input type="radio" name="scroll" checked={scroll === device} onChange={() => onPreferences({ scroll: device })} />{TEXT.settings.devices[device]}</label>
          ))}
        </section>
        <section aria-labelledby="settings-stops">
          <Title id="settings-stops" name={TEXT.settings.stops} help={TEXT.settings.stopsHelp} reset={TEXT.settings.allStops} onReset={() => onPreferences({ skipped: [] })} />
          <ul className="checks">
            <li><label className="check"><input type="checkbox" checked disabled />{TEXT.settings.offer}</label></li>
            <li><label className="check"><input type="checkbox" checked disabled />{TEXT.settings.vote}</label></li>
            {OPTIONAL_SCENES.map(renderStop)}
          </ul>
        </section>
        <section aria-labelledby="settings-keys">
          <Title id="settings-keys" name={TEXT.settings.keys} help={TEXT.settings.help} reset={TEXT.settings.reset} onReset={onDefault} />
          <div className="keys">
            {GROUPS.map(({ id, shortcuts: ids }) => <div key={id} className="group"><h3>{TEXT.settings.groups[id]}</h3><ul>{ids.map(renderRow)}</ul></div>)}
          </div>
        </section>
      </div>
    </main>
  );
}

interface TitleProps { id: string; name: string; help: string; reset: string; onReset: () => void }
const Title = ({ id, name, help, reset, onReset }: TitleProps) => (
  <div className="title">
    <div><h2 id={id}>{name}</h2><p className="muted">{help}</p></div>
    <button type="button" onClick={onReset}>{reset}</button>
  </div>
);
