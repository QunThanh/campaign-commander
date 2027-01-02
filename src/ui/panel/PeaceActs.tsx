import { ceasefireProblem, type Command, type Problem } from '../../core/commands.ts';
import { mayVote } from '../../core/council.ts';
import { punishedIn, warBetween } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import { goalOf, mayDemand } from '../../core/peace.ts';
import type { GameState, War } from '../../core/state.ts';
import type { IconName } from '../icons.ts';
import { countryProblemWords, paymentWords, percentWords, TEXT } from '../words.ts';
import { Act } from './parts.tsx';

interface Props {
  game: Game;
  faction: number;
  isLocked: boolean;
  onCommand: (command: Command) => void;
  onDemand: (faction: number) => void;
  onTerms: (faction: number) => void;
}

const { country: LABEL } = TEXT;

/** Turns until the side of `main` may vote on peace again, 0 when now. */
export const waitOf = (state: GameState, war: War, main: number): number => (mayVote(state, war, main) ? 0 : (war.quiet[war.sides[0] === main ? 0 : 1] ?? state.turn) - state.turn);

/** The ways to end the war with a country, or nothing without one. */
export function PeaceActs({ game, faction, isLocked, onCommand, onDemand, onTerms }: Props) {
  const { world, state } = game;
  const { player } = state;
  const war = warBetween(state, player, faction);
  if (!war) return null;

  const problem = ceasefireProblem(state, faction);
  const canDemand = mayDemand(world, state, war, player);
  const isGivingIn = punishedIn(war) === player;
  const act = (name: string, icon: IconName, why: Problem | null, note: string, onClick: () => void) =>
    <Act name={name} icon={icon} note={why ? countryProblemWords(world, state, faction, why) : note} isOff={isLocked || why !== null} onClick={onClick} />;
  return (
    <>
      {act(LABEL.ceasefire, 'dove', problem, LABEL.ceasefireNote(percentWords(world.rules.peace.ceasefireChance(world, state, player, faction)), paymentWords(game, faction)), () => onCommand({ type: 'proposeCeasefire', to: faction }))}
      {canDemand && act(LABEL.demand, 'crown', null, LABEL.demandNote, () => onDemand(faction))}
      {isGivingIn && act(TEXT.tyranny.giveIn, 'scroll-quill', problem, TEXT.tyranny.giveInNote, () => onTerms(faction))}
      {!canDemand && !isGivingIn && act(LABEL.terms, 'scroll-quill', problem, LABEL.termsNote(percentWords(goalOf(world, war, player))), () => onTerms(faction))}
    </>
  );
}
