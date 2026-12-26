import { useCallback, useMemo, useState } from 'react';
import { DIFFICULTIES, type Difficulty } from '../core/packs/types.ts';
import type { World } from '../core/rules.ts';
import { playableLords } from '../core/setup.ts';
import { BundleContext, Flag, LordLand } from './art.tsx';
import type { SavedNote } from './savedGames.ts';
import { useSettled } from './settled.ts';
import { DIFFICULTY_NAMES, difficultyNote, replaceQuestion, TEXT } from './words.ts';

export interface Picked { player: string; difficulty: Difficulty }
/** How the player wants to begin: by telling the stories, by letting chance tell them, or at once in a campaign without any. */
export type Way = 'told' | 'random' | 'plain';

interface Props {
  world: World;
  /** The saved game that a new one would replace. */
  saved: SavedNote | null;
  /** What was picked before the player came back from the stories. */
  picked: Picked | null;
  onStart: (picked: Picked, way: Way) => void;
  onCancel: () => void;
}

export function SetupScreen({ world, saved, picked, onStart, onCancel }: Props) {
  const { bundle } = world;
  const { campaign, manifest, map, balance, stories } = bundle;
  const lords = useMemo(() => playableLords(world), [world]);
  const [player, setPlayer] = useState(() => (lords.find(({ id }) => id === (picked?.player ?? campaign.defaultFaction)) ?? lords[0])?.id ?? '');
  const [difficulty, setDifficulty] = useState<Difficulty>(picked?.difficulty ?? 'normal');
  // Coming back from the stories, the question has been answered already.
  const question = picked ? null : replaceQuestion(saved);
  const [asked, setAsked] = useState<Way | null>(null);

  const start = useCallback((way: Way) => onStart({ player, difficulty }, way), [difficulty, onStart, player]);
  const onWay = useCallback((way: Way) => {
    if (question === null) return start(way);
    setAsked(way);
  }, [question, start]);

  const isSettled = useSettled();
  const lord = lords.find(({ id }) => id === player);
  const indexOf = (id: string) => campaign.factions.findIndex((faction) => faction.id === id);
  const seatOf = (capital: number, provinces: number) => TEXT.setup.seat(map.provinces[capital]?.name ?? '?', provinces);

  return (
    <BundleContext value={bundle}>
      <main className="setup pick" inert={!isSettled}>
        <h1>{manifest.name}</h1>
        <div className="setup-choices">
          <fieldset className="lords">
            <legend>{TEXT.setup.who}</legend>
            {lords.map(({ id, name, color, capital, provinces }) => (
              <label key={id} className="choice">
                <input type="radio" name="lord" value={id} checked={player === id} onChange={() => setPlayer(id)} />
                <Flag id={id} color={color} index={indexOf(id)} />
                <span><strong>{name}</strong><small>{seatOf(capital, provinces)}</small></span>
              </label>
            ))}
          </fieldset>
          {lord && (
            <section className="hero" aria-label={lord.name} key={lord.id}>
              <header>
                <LordLand lord={lord.id} capital={lord.capital} />
                <Flag id={lord.id} color={lord.color} index={indexOf(lord.id)} />
                <div><h2>{lord.name}</h2><p>{seatOf(lord.capital, lord.provinces)}</p></div>
              </header>
              <div className="about">{stories?.heroes[lord.id]?.about.map((text) => <p key={text}>{text}</p>)}</div>
            </section>
          )}
        </div>
        <div className="setup-foot">
          <fieldset className="difficulties">
            <legend>{TEXT.setup.difficulty}</legend>
            {DIFFICULTIES.map((id) => (
              <label key={id} className="choice">
                <input type="radio" name="difficulty" value={id} checked={difficulty === id} onChange={() => setDifficulty(id)} />
                <span><strong>{DIFFICULTY_NAMES[id]}</strong><small>{difficultyNote(balance.difficulty[id]?.power ?? 1)}</small></span>
              </label>
            ))}
          </fieldset>
          {asked && (
            <div className="question" role="alertdialog" aria-label={TEXT.setup.startAnew}>
              <p>{question}</p>
              <div className="buttons">
                <button type="button" className="danger" onClick={() => start(asked)}>{TEXT.setup.replace}</button>
                <button type="button" onClick={() => setAsked(null)}>{TEXT.cancel}</button>
              </div>
            </div>
          )}
          {!asked && (
            <div className="buttons">
              {!stories && <button type="button" className="primary" disabled={!player} onClick={() => onWay('plain')}>{TEXT.setup.start}</button>}
              {stories && <button type="button" className="primary" disabled={!player} onClick={() => onWay('told')}>{TEXT.setup.tell}</button>}
              {stories && <button type="button" disabled={!player} onClick={() => onWay('random')}>{TEXT.setup.random}</button>}
              <button type="button" onClick={onCancel}>{TEXT.setup.back}</button>
            </div>
          )}
        </div>
      </main>
    </BundleContext>
  );
}
