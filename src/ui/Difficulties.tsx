import { DIFFICULTIES, type Balance, type Difficulty } from '../core/packs/types.ts';
import { DIFFICULTY_NAMES, difficultyNote, TEXT } from './words.ts';

interface Props { balance: Balance; picked: Difficulty; onPick: (difficulty: Difficulty) => void }

/** How strong the countries of the computer are. */
export function Difficulties({ balance, picked, onPick }: Props) {
  return (
    <fieldset className="difficulties">
      <legend>{TEXT.setup.difficulty}</legend>
      {DIFFICULTIES.map((id) => (
        <label key={id} className="choice">
          <input type="radio" name="difficulty" value={id} checked={picked === id} onChange={() => onPick(id)} />
          <span><strong>{DIFFICULTY_NAMES[id]}</strong><small>{difficultyNote(balance.difficulty[id]?.power ?? 1)}</small></span>
        </label>
      ))}
    </fieldset>
  );
}
