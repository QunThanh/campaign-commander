import type { RealmAct } from '../../core/commands.ts';
import type { Game } from '../../core/game.ts';
import type { IconName } from '../icons.ts';
import { realmQuestion, TEXT } from '../words.ts';
import { Act, Ask } from './parts.tsx';

export const REALM_ICONS: Record<RealmAct, IconName> = { askVassal: 'crown', releaseVassal: 'walking-boot', annex: 'scroll-quill', stopAnnex: 'cancel' };

interface Props { game: Game; act: RealmAct; on: number; isLocked: boolean; onYes: () => void; onNo: () => void }

export function RealmQuestion({ game, act, on, isLocked, onYes, onNo }: Props) {
  const { title, text, warning } = realmQuestion(game.world, game.state, act, on);
  const name = TEXT.country[act];
  const isLoss = act === 'releaseVassal' || act === 'stopAnnex';
  return (
    <Ask icon={REALM_ICONS[act]} name={name} title={title} text={text} warning={warning}>
      <Act name={TEXT.cancel} onClick={onNo} />
      <Act name={name} kind={isLoss ? 'danger' : 'main'} isOff={isLocked} onClick={onYes} />
    </Ask>
  );
}
