import type { sailQuestion } from '../words.ts';
import { TEXT } from '../words.ts';
import { Act, Ask } from './parts.tsx';

interface Props { question: NonNullable<ReturnType<typeof sailQuestion>>; onYes: () => void; onNo: () => void }

export function SailQuestion({ question, onYes, onNo }: Props) {
  return (
    <Ask icon="treasure-map" name={TEXT.sea.sail} {...question}>
      <Act name={TEXT.cancel} onClick={onNo} />
      <Act name={TEXT.sea.sail} kind="main" onClick={onYes} />
    </Ask>
  );
}
