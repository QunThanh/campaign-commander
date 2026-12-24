import { useCallback, useMemo, useState } from 'react';
import { DIFFICULTIES, type Difficulty } from '../core/packs/types.ts';
import type { World } from '../core/rules.ts';
import { playableLords } from '../core/setup.ts';
import { BundleContext, Flag } from './art.tsx';
import type { SavedNote } from './savedGames.ts';
import { DIFFICULTY_NAMES, difficultyNote, replaceQuestion, TEXT } from './words.ts';

interface Props {
  world: World;
  /** The saved game that a new one would replace. */
  saved: SavedNote | null;
  onStart: (world: World, player: string, difficulty: Difficulty) => void;
  onCancel: () => void;
}

export function SetupScreen({ world, saved, onStart, onCancel }: Props) {
  const { bundle: { campaign, manifest, map, balance } } = world;
  const lords = useMemo(() => playableLords(world), [world]);
  const [player, setPlayer] = useState(() => (lords.find(({ id }) => id === campaign.defaultFaction) ?? lords[0])?.id ?? '');
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const question = replaceQuestion(saved);
  const [isAsking, setIsAsking] = useState(false);

  const start = useCallback(() => onStart(world, player, difficulty), [difficulty, onStart, player, world]);
  const onSubmit = useCallback(() => {
    if (question === null) return start();
    setIsAsking(true);
  }, [question, start]);

  return (
    <BundleContext value={world.bundle}>
    <main className="setup">
      <h1>{manifest.name}</h1>
      <div className="setup-choices">
        <fieldset>
          <legend>{TEXT.setup.who}</legend>
          <div className="lords">
            {lords.map(({ id, name, color, capital, provinces }) => (
              <label key={id} className="choice">
                <input type="radio" name="lord" value={id} checked={player === id} onChange={() => setPlayer(id)} />
                <Flag id={id} color={color} index={campaign.factions.findIndex((faction) => faction.id === id)} />
                <span><strong>{name}</strong><small>{TEXT.setup.seat(map.provinces[capital]?.name ?? '?', provinces)}</small></span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>{TEXT.setup.difficulty}</legend>
          <div className="difficulties">
            {DIFFICULTIES.map((id) => (
              <label key={id} className="choice">
                <input type="radio" name="difficulty" value={id} checked={difficulty === id} onChange={() => setDifficulty(id)} />
                <span><strong>{DIFFICULTY_NAMES[id]}</strong><small>{difficultyNote(balance.difficulty[id]?.power ?? 1)}</small></span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      {isAsking && (
        <div className="question" role="alertdialog" aria-label={TEXT.setup.startAnew}>
          <p>{question}</p>
          <div className="buttons">
            <button type="button" className="danger" onClick={start}>{TEXT.setup.replace}</button>
            <button type="button" onClick={() => setIsAsking(false)}>{TEXT.cancel}</button>
          </div>
        </div>
      )}
      {!isAsking && (
        <div className="buttons">
          <button type="button" className="primary" disabled={!player} onClick={onSubmit}>{TEXT.setup.start}</button>
          <button type="button" onClick={onCancel}>{TEXT.setup.back}</button>
        </div>
      )}
    </main>
    </BundleContext>
  );
}
