import { allianceProblem, ceasefireProblem, warProblem, type Command, type Problem, type RealmAct } from '../../core/commands.ts';
import { allied, alliesOf, enemiesOf, lordOf, vassalsOf, warBetween } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import { mayDemand } from '../../core/peace.ts';
import { effortProblem, isJustWar } from '../../core/relations.ts';
import { standingOf } from '../../core/standing.ts';
import type { Effort } from '../../core/state.ts';
import { Banner } from '../art.tsx';
import type { IconName } from '../icons.ts';
import { ALLIANCE_REASON_WORDS, breakQuestion, hostilityWords, opinionWords, percentWords, PROBLEM_WORDS, placeName, realmLineWords, standingWords, TEXT, turnsLeftWords } from '../words.ts';
import { Bar } from './Bar.tsx';
import { Act, FlagOf, Head, Panel, Tiles } from './parts.tsx';
import { RealmActs } from './RealmActs.tsx';

interface Props {
  game: Game;
  faction: number;
  /** Asking whether to end the alliance with it. */
  isLeaving: boolean;
  isLocked: boolean;
  onCommand: (command: Command) => void;
  onLeaving: (isAsked: boolean) => void;
  onRealm: (act: RealmAct) => void;
  onWar: (faction: number) => void;
  onDemand: (faction: number) => void;
  onFaction: (faction: number) => void;
  onClose: () => void;
}

const { country: LABEL } = TEXT;
const signed = (value: number): string => `${value > 0 ? '+' : ''}${percentWords(value)}`;

/** Another country; that of the player has a page of its own. */
export function FactionPanel({ game, faction: index, isLeaving, isLocked, onCommand, onLeaving, onRealm, onWar, onDemand, onFaction, onClose }: Props) {
  const { world, state, bundle } = game;
  const { player } = state;
  const faction = state.factions[index];
  if (!faction) return null;

  const { relations, peace } = bundle.balance;
  const war = warBetween(state, player, index);
  const isAlly = allied(state, player, index);
  const alliance = state.alliances.find(({ sides }) => sides.includes(player) && sides.includes(index));
  const truce = state.truces.find(({ sides, until }) => sides.includes(player) && sides.includes(index) && until > state.turn);
  const opinion = opinionWords(world, state, index);
  const effort = state.efforts.find(({ from, to }) => from === player && to === index);
  const { chance, reasons } = world.rules.relations.allianceChance(world, state, player, index);
  const lord = lordOf(state, index);
  const isMine = lord === player;
  const vassals = vassalsOf(state, index);
  const tribute = isMine ? -(world.rules.economy.incomes(world, state)[index]?.tribute ?? 0) : 0;
  const lines = realmLineWords(world, state, index);
  const hostility = hostilityWords(state, index);
  const land = state.owner.flatMap((owner, province) => (owner === index + 1 ? [province] : []));

  const names = (others: number[]) => {
    if (others.length === 0) return LABEL.nobody;
    return (
      <span className="names">
        {others.map((other) => <button key={other} type="button" className="link" onClick={() => onFaction(other)}>{other === player ? LABEL.you : state.factions[other]?.name}</button>)}
      </span>
    );
  };
  const act = (name: string, icon: IconName, problem: Problem | null, note: string, onClick: () => void) =>
    <Act key={name} name={name} icon={icon} note={problem ? PROBLEM_WORDS[problem] : note} isOff={isLocked || problem !== null} onClick={onClick} />;
  const work = (name: string, icon: IconName, kind: Effort['kind'], perTurn: number) =>
    act(name, icon, effortProblem(world, state, player, index, kind), LABEL.effortNote(perTurn, relations.effortTurns), () => onCommand({ type: 'effort', on: index, kind }));
  const canDemand = war !== undefined && mayDemand(world, state, war, player);

  return (
    <Panel place="details" name={LABEL.name} about={index}>
      <Head title={faction.name} note={LABEL.seat(placeName(bundle, faction.capital))} flag={<FlagOf game={game} faction={index} />} banner={<Banner color={faction.color} land={land} />} onClose={onClose} />
      <div className="body">
        <Tiles
          tiles={[
            ...(faction.kind === 'major' ? [{ name: LABEL.standing, value: standingWords(standingOf(world, state, index)), title: LABEL.standingNote }] : []),
            { name: LABEL.provinces, value: land.length },
            ...(bundle.campaign.cultures.length > 0 ? [{ name: LABEL.culture, value: bundle.campaign.cultures.find(({ id }) => id === faction.culture)?.name ?? '?' }] : []),
            { name: LABEL.fights, value: names(enemiesOf(state, index)) },
            { name: LABEL.allies, value: names(alliesOf(state, index)) },
            ...(lord !== null && !isMine ? [{ name: LABEL.lord, value: names([lord]) }] : []),
            ...(vassals.length > 0 ? [{ name: LABEL.vassals, value: names(vassals) }] : []),
          ]}
        />
        <Bar
          name={LABEL.opinion} value={opinion.value} min={-100} max={100} text={LABEL.opinionOf(opinion.value, opinion.label)}
          marks={[{ at: relations.hatred, name: LABEL.hatred }, { at: relations.friend, name: LABEL.friend }, { at: relations.ally, name: LABEL.ally }]}
        />
        {truce && <p className="muted">{LABEL.truce(turnsLeftWords(state, truce.until))}</p>}
        {alliance && <p className="muted">{LABEL.alliance(turnsLeftWords(state, alliance.until))}</p>}
        {isMine && <p className="muted">{LABEL.tribute(tribute)}</p>}
        {hostility && <p className="problem">{hostility}</p>}
        {lines.map(({ short, long, isBad }) => <p key={short} className={isBad ? 'problem' : 'muted'}>{long}</p>)}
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
          <RealmActs game={game} faction={index} isLocked={isLocked} onAsk={onRealm} />
          {war && act(LABEL.ceasefire, 'dove', ceasefireProblem(state, index), LABEL.ceasefireNote(percentWords(world.rules.peace.ceasefireChance(world, state, player, index))), () => onCommand({ type: 'proposeCeasefire', to: index }))}
          {war && <Act name={LABEL.demand} icon="crown" note={canDemand ? LABEL.demandNote : LABEL.demandAt(percentWords(peace.demandAt))} isOff={isLocked || !canDemand} onClick={() => onDemand(index)} />}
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
