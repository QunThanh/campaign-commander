import { useState } from 'react';
import { allianceProblem, ceasefireProblem, warProblem, type Command, type Problem } from '../../core/commands.ts';
import { allied, alliesOf, enemiesOf, warBetween } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import { mayDemand } from '../../core/peace.ts';
import { effortProblem, isHated } from '../../core/relations.ts';
import type { Effort } from '../../core/state.ts';
import { Banner } from '../art.tsx';
import type { IconName } from '../icons.ts';
import { ALLIANCE_REASON_WORDS, breakQuestion, opinionWords, percentWords, PROBLEM_WORDS, provinceName, TEXT, turnsLeftWords } from '../words.ts';
import { Bar } from './Bar.tsx';
import { Act, FlagOf, Head, Panel, Tiles } from './parts.tsx';

interface Props {
  game: Game;
  faction: number;
  isLocked: boolean;
  onCommand: (command: Command) => void;
  onWar: (faction: number) => void;
  onDemand: (faction: number) => void;
  onFaction: (faction: number) => void;
  onClose: () => void;
}

const { country: LABEL } = TEXT;
const signed = (value: number): string => `${value > 0 ? '+' : ''}${percentWords(value)}`;

export function FactionPanel({ game, faction: index, isLocked, onCommand, onWar, onDemand, onFaction, onClose }: Props) {
  // Asked about one country at a time; another country's panel starts without the question.
  const [leaving, setLeaving] = useState<number | null>(null);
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
      <Head title={faction.name} note={LABEL.seat(provinceName(bundle, faction.capital))} flag={<FlagOf game={game} faction={index} />} banner={<Banner color={faction.color} land={land} />} onClose={onClose} />
      <div className="body">
        <Tiles
          tiles={[
            { name: LABEL.provinces, value: land.length },
            ...(bundle.campaign.cultures.length > 0 ? [{ name: LABEL.culture, value: bundle.campaign.cultures.find(({ id }) => id === faction.culture)?.name ?? '?' }] : []),
            { name: LABEL.fights, value: names(enemiesOf(state, index)) },
            { name: LABEL.allies, value: names(alliesOf(state, index)) },
          ]}
        />
        {index !== player && (
          <>
            <Bar
              name={LABEL.opinion} value={opinion.value} min={-100} max={100} text={LABEL.opinionOf(opinion.value, opinion.label)}
              marks={[{ at: relations.hatred, name: LABEL.hatred }, { at: relations.friend, name: LABEL.friend }, { at: relations.ally, name: LABEL.ally }]}
            />
            {truce && <p className="muted">{LABEL.truce(turnsLeftWords(state, truce.until))}</p>}
            {alliance && <p className="muted">{LABEL.alliance(turnsLeftWords(state, alliance.until))}</p>}
            {isAlly && leaving === index && (
              <div className="question" role="alertdialog" aria-label={LABEL.leave}>
                <p>{breakQuestion(world, state, index)}</p>
                <div className="buttons">
                  <Act name={TEXT.cancel} onClick={() => setLeaving(null)} />
                  <Act name={LABEL.leave} kind="danger" isOff={isLocked} onClick={() => { setLeaving(null); onCommand({ type: 'endAlliance', with: index }); }} />
                </div>
              </div>
            )}
            <div className="buttons">
              {war && act(LABEL.ceasefire, 'dove', ceasefireProblem(state, index), LABEL.ceasefireNote(percentWords(world.rules.peace.ceasefireChance(world, state, player, index))), () => onCommand({ type: 'proposeCeasefire', to: index }))}
              {war && <Act name={LABEL.demand} icon="crown" note={canDemand ? LABEL.demandNote : LABEL.demandAt(percentWords(peace.demandAt))} isOff={isLocked || !canDemand} onClick={() => onDemand(index)} />}
              {effort && <Act name={LABEL.stop} icon="cancel" note={LABEL.acting(effort.kind, turnsLeftWords(state, effort.until))} isOff={isLocked} onClick={() => onCommand({ type: 'stopEffort', on: index })} />}
              {!effort && !war && work(LABEL.improve, 'peace-dove', 'improve', relations.improve)}
              {!effort && !isAlly && work(LABEL.provoke, 'flame', 'provoke', relations.provoke)}
              {!war && !isAlly && act(LABEL.offer, 'shaking-hands', allianceProblem(world, state, index), LABEL.offerNote(percentWords(chance)), () => onCommand({ type: 'offerAlliance', to: index }))}
              {!war && !isAlly && act(LABEL.war, 'sword-clash', warProblem(state, index), isHated(world, state, player, index) ? LABEL.justWar : LABEL.unjustWar, () => onWar(index))}
              {isAlly && leaving !== index && act(LABEL.leave, 'cancel', null, LABEL.leaveNote, () => setLeaving(index))}
            </div>
            {!war && !isAlly && (
              <div className="row">
                <h3>{LABEL.reasons}</h3>
                <dl className="facts">
                  {reasons.flatMap(({ reason, value }) => [<dt key={reason}>{ALLIANCE_REASON_WORDS[reason]}</dt>, <dd key={`${reason}/value`}>{signed(value)}</dd>])}
                </dl>
              </div>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}
