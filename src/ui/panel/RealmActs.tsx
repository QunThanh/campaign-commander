import { annexOffer } from '../../core/annex.ts';
import { realmProblem, type RealmAct } from '../../core/commands.ts';
import { allied, lordOf, warBetween } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import { percentWords, TEXT, vassalProblemWords } from '../words.ts';
import { Act } from './parts.tsx';
import { REALM_ICONS } from './RealmQuestion.tsx';

interface Props { game: Game; faction: number; isLocked: boolean; onAsk: (act: RealmAct) => void }

const { country: LABEL } = TEXT;

/** Winning a country over: allies become vassals, vassals and chieftains are annexed. */
export function RealmActs({ game, faction, isLocked, onAsk }: Props) {
  const { world, state } = game;
  const { player } = state;
  const isVassal = lordOf(state, faction) === player;
  const isAnnexing = state.annexations.some(({ by, of }) => by === player && of === faction);
  const canAnnex = isVassal || (state.factions[faction]?.kind === 'chieftain' && !warBetween(state, player, faction));

  const act = (type: RealmAct, noteOf: () => string) => {
    const problem = realmProblem(world, state, type, faction);
    return <Act name={LABEL[type]} icon={REALM_ICONS[type]} note={problem ? vassalProblemWords(world, state, faction, problem) : noteOf()} isOff={isLocked || problem !== null} onClick={() => onAsk(type)} />;
  };
  const annexNote = () => {
    const { total, turns, perTurn } = annexOffer(world, state, player, faction);
    return LABEL.annexNote(total, turns, perTurn);
  };
  return (
    <>
      {allied(state, player, faction) && act('askVassal', () => LABEL.offerNote(percentWords(world.rules.relations.vassalChance(world, state, player, faction))))}
      {isAnnexing && act('stopAnnex', () => LABEL.stopNote)}
      {canAnnex && !isAnnexing && act('annex', annexNote)}
      {isVassal && act('releaseVassal', () => LABEL.releaseNote)}
    </>
  );
}
