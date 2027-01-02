import { allianceProblem, warProblem, type Command, type Problem, type RealmAct } from '../../core/commands.ts';
import { allied, lordOf, warBetween } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import { effortProblem, isJustWar } from '../../core/relations.ts';
import { endingWith, renewProblem } from '../../core/renewal.ts';
import { standingOf } from '../../core/standing.ts';
import type { Effort } from '../../core/state.ts';
import { Banner } from '../art.tsx';
import type { IconName } from '../icons.ts';
import { ALLIANCE_REASON_WORDS, breakQuestion, countryProblemWords, hostilityWords, opinionWords, percentWords, placeName, realmLineWords, renewWords, standingWords, TEXT, turnsLeftWords } from '../words.ts';
import { BallotRows } from './BallotRows.tsx';
import { Bar } from './Bar.tsx';
import { Pacts } from './Pacts.tsx';
import { Act, FlagOf, Head, Panel, Tiles } from './parts.tsx';
import { PeaceActs } from './PeaceActs.tsx';
import { RealmActs } from './RealmActs.tsx';
import { TyrannyBar } from './Tyranny.tsx';

interface Props {
  game: Game;
  faction: number;
  /** Asking whether to end the alliance with it. */
  isLeaving: boolean;
  isLocked: boolean;
  onCommand: (command: Command) => void;
  onLeaving: (isAsked: boolean) => void;
  onAnnex: () => void;
  /** Wins over a province that has voted against joining. */
  onOffer: (command: Command) => void;
  onRealm: (act: RealmAct) => void;
  onWar: (faction: number) => void;
  onDemand: (faction: number) => void;
  onTerms: (faction: number) => void;
  onFaction: (faction: number) => void;
  onClose: () => void;
}

const { country: LABEL } = TEXT;
const signed = (value: number): string => `${value > 0 ? '+' : ''}${percentWords(value)}`;

/** Another country; that of the player has a page of its own. */
export function FactionPanel({ game, faction: index, isLeaving, isLocked, onCommand, onLeaving, onAnnex, onOffer, onRealm, onWar, onDemand, onTerms, onFaction, onClose }: Props) {
  const { world, state, bundle } = game;
  const { player } = state;
  const faction = state.factions[index];
  if (!faction) return null;

  const { relations, tyranny } = bundle.balance;
  const war = warBetween(state, player, index);
  const isAlly = allied(state, player, index);
  const opinion = opinionWords(world, state, index);
  const effort = state.efforts.find(({ from, to }) => from === player && to === index);
  const { chance, reasons } = world.rules.relations.allianceChance(world, state, player, index);
  const lord = lordOf(state, index);
  const isMine = lord === player;
  const tribute = isMine ? -(world.rules.economy.incomes(world, state)[index]?.tribute ?? 0) : 0;
  const lines = realmLineWords(world, state, index);
  const hostility = hostilityWords(state, index);
  const land = state.owner.flatMap((owner, province) => (owner === index + 1 ? [province] : []));

  const act = (name: string, icon: IconName, problem: Problem | null, note: string, onClick: () => void) =>
    <Act key={name} name={name} icon={icon} note={problem ? countryProblemWords(world, state, index, problem) : note} isOff={isLocked || problem !== null} onClick={onClick} />;
  const work = (name: string, icon: IconName, kind: Effort['kind'], perTurn: number) =>
    act(name, icon, effortProblem(world, state, player, index, kind), LABEL.effortNote(perTurn, relations.effortTurns), () => onCommand({ type: 'effort', on: index, kind }));
  const isEnding = endingWith(state, player).some((one) => one.with === index);
  const renewal = renewWords(game, index);

  return (
    <Panel place="details" name={LABEL.name} about={index}>
      <Head title={faction.name} note={LABEL.seat(placeName(bundle, faction.capital))} flag={<FlagOf game={game} faction={index} />} banner={<Banner color={faction.color} land={land} />} onClose={onClose} />
      <div className="body">
        <Tiles
          tiles={[
            ...(faction.kind === 'major' ? [{ name: LABEL.standing, value: standingWords(standingOf(world, state, index)), title: LABEL.standingNote }] : []),
            { name: LABEL.provinces, value: land.length },
            ...(bundle.campaign.cultures.length > 0 ? [{ name: LABEL.culture, value: bundle.campaign.cultures.find(({ id }) => id === faction.culture)?.name ?? '?' }] : []),
          ]}
        />
        <Bar
          name={LABEL.opinion} value={opinion.value} min={-100} max={100} text={LABEL.opinionOf(opinion.value, opinion.label)}
          marks={[{ at: relations.hatred, name: LABEL.hatred }, { at: relations.friend, name: LABEL.friend }, { at: relations.ally, name: LABEL.ally }]}
        />
        {lord === null && tyranny && faction.kind === 'major' && <><TyrannyBar game={game} faction={index} /><p className="muted">{TEXT.tyranny.about(tyranny.punishedAt)}</p></>}
        <Pacts game={game} faction={index} onFaction={onFaction} />
        {isMine && <p className="muted">{LABEL.tribute(tribute)}</p>}
        {hostility && <p className="problem">{hostility}</p>}
        {lines.map(({ short, long, isBad }) => <p key={short} className={isBad ? 'problem' : 'muted'}>{long}</p>)}
        <BallotRows game={game} of={index} isLocked={isLocked} onCommand={onOffer} />
        {isAlly && isLeaving && (
          <div className="question" role="alertdialog" aria-label={LABEL.leave}>
            <p>{breakQuestion(world, state, index)}</p>
            <div className="buttons">
              <Act name={TEXT.cancel} onClick={() => onLeaving(false)} />
              <Act name={LABEL.leave} kind="danger" isOff={isLocked} onClick={() => onCommand({ type: 'endAlliance', with: index })} />
            </div>
          </div>
        )}
        <div className="buttons">
          <RealmActs game={game} faction={index} isLocked={isLocked} onAnnex={onAnnex} onAsk={onRealm} />
          <PeaceActs game={game} faction={index} isLocked={isLocked} onCommand={onCommand} onDemand={onDemand} onTerms={onTerms} />
          {isEnding && act(renewal.name, 'shaking-hands', renewProblem(world, state, player, index), renewal.note, () => onCommand({ type: 'renew', with: index }))}
          {effort && <Act name={LABEL.stop} icon="cancel" note={LABEL.acting(effort.kind, turnsLeftWords(state, effort.until))} isOff={isLocked} onClick={() => onCommand({ type: 'stopEffort', on: index })} />}
          {!effort && !war && work(LABEL.improve, 'peace-dove', 'improve', relations.improve)}
          {!effort && !isAlly && !isMine && work(LABEL.provoke, 'flame', 'provoke', relations.provoke)}
          {!war && !isAlly && !isMine && act(LABEL.offer, 'shaking-hands', allianceProblem(world, state, index), LABEL.offerNote(percentWords(chance)), () => onCommand({ type: 'offerAlliance', to: index }))}
          {!war && !isAlly && !isMine && act(LABEL.war, 'sword-clash', warProblem(state, index), isJustWar(world, state, player, index) ? LABEL.justWar : LABEL.unjustWar, () => onWar(index))}
          {isAlly && !isLeaving && act(LABEL.leave, 'cancel', null, LABEL.leaveNote, () => onLeaving(true))}
        </div>
        {!war && !isAlly && lord === null && (
          <div className="row">
            <h3>{LABEL.reasons}</h3>
            <dl className="facts">
              {reasons.flatMap(({ reason, value }) => [<dt key={reason}>{ALLIANCE_REASON_WORDS[reason]}</dt>, <dd key={`${reason}/value`}>{signed(value)}</dd>])}
            </dl>
          </div>
        )}
      </div>
    </Panel>
  );
}
