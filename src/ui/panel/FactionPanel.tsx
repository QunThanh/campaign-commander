import { useState } from 'react';
import { allianceProblem, ceasefireProblem, warProblem, type Command, type Problem } from '../../core/commands.ts';
import { allied, alliesOf, enemiesOf, warBetween } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import { mayDemand } from '../../core/peace.ts';
import { effortProblem } from '../../core/relations.ts';
import type { Effort } from '../../core/state.ts';
import { ALLIANCE_REASON_WORDS, breakQuestion, opinionWords, percentWords, PROBLEM_WORDS, provinceName, TEXT, turnsLeftWords } from '../words.ts';
import { Bar } from './Bar.tsx';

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

  const { relations } = bundle.balance;
  const war = warBetween(state, player, index);
  const isAlly = allied(state, player, index);
  const alliance = state.alliances.find(({ sides }) => sides.includes(player) && sides.includes(index));
  const truce = state.truces.find(({ sides, until }) => sides.includes(player) && sides.includes(index) && until > state.turn);
  const opinion = opinionWords(world, state, index);
  const effort = state.efforts.find(({ from, to }) => from === player && to === index);
  const { chance, reasons } = world.rules.relations.allianceChance(world, state, player, index);

  const country = (other: number) => <button key={other} type="button" className="link" onClick={() => onFaction(other)}>{other === player ? LABEL.you : state.factions[other]?.name}</button>;
  const action = (name: string, problem: Problem | null, note: string, onClick: () => void) => (
    <li key={name}>
      <button type="button" disabled={isLocked || problem !== null} onClick={onClick}>{name}</button>
      <span className="muted">{problem ? PROBLEM_WORDS[problem] : note}</span>
    </li>
  );
  const work = (name: string, kind: Effort['kind'], perTurn: number) =>
    action(name, effortProblem(world, state, player, index, kind), LABEL.effortNote(perTurn, relations.effortTurns), () => onCommand({ type: 'effort', on: index, kind }));

  return (
    <section className="faction" aria-label={LABEL.name}>
      <div>
        <h2>{faction.name}</h2>
        <p className="owner"><i style={{ background: faction.color }} /><span>{LABEL.seat(provinceName(bundle, faction.capital))}</span></p>
      </div>
      <dl className="facts">
        <dt>{LABEL.provinces}</dt><dd>{state.owner.filter((owner) => owner === index + 1).length}</dd>
        <dt>{LABEL.culture}</dt><dd>{bundle.campaign.cultures.find(({ id }) => id === faction.culture)?.name ?? '?'}</dd>
        <dt>{LABEL.fights}</dt><dd className="names">{enemiesOf(state, index).map(country)}{enemiesOf(state, index).length === 0 && LABEL.nobody}</dd>
        <dt>{LABEL.allies}</dt><dd className="names">{alliesOf(state, index).map(country)}{alliesOf(state, index).length === 0 && LABEL.nobody}</dd>
      </dl>
      {index !== player && (
        <>
          <Bar
            name={LABEL.opinion} value={opinion.value} min={-100} max={100} text={LABEL.opinionOf(opinion.value, opinion.label)}
            marks={[{ at: relations.hatred, name: LABEL.hatred }, { at: relations.friend, name: LABEL.friend }, { at: relations.ally, name: LABEL.ally }]}
          />
          {truce && <p className="muted">{LABEL.truce(turnsLeftWords(state, truce.until))}</p>}
          {alliance && <p className="muted">{LABEL.alliance(turnsLeftWords(state, alliance.until))}</p>}
          {effort && (
            <div className="hint">
              <p>{LABEL.acting(effort.kind, turnsLeftWords(state, effort.until))}</p>
              <div className="buttons"><button type="button" disabled={isLocked} onClick={() => onCommand({ type: 'stopEffort', on: index })}>{LABEL.stop}</button></div>
            </div>
          )}
          {isAlly && leaving === index && (
            <div className="question" role="alertdialog" aria-label={LABEL.leave}>
              <p>{breakQuestion(world, state, index)}</p>
              <div className="buttons">
                <button type="button" className="danger" disabled={isLocked} onClick={() => { setLeaving(null); onCommand({ type: 'endAlliance', with: index }); }}>{LABEL.leave}</button>
                <button type="button" onClick={() => setLeaving(null)}>{TEXT.cancel}</button>
              </div>
            </div>
          )}
          <ul className="choices">
            {!effort && !war && work(LABEL.improve, 'improve', relations.improve)}
            {!effort && !isAlly && work(LABEL.provoke, 'provoke', relations.provoke)}
            {!war && !isAlly && action(LABEL.war, warProblem(state, index), LABEL.warNote, () => onWar(index))}
            {!war && !isAlly && action(LABEL.offer, allianceProblem(world, state, index), LABEL.offerNote(percentWords(chance)), () => onCommand({ type: 'offerAlliance', to: index }))}
            {isAlly && leaving !== index && action(LABEL.leave, null, LABEL.leaveNote, () => setLeaving(index))}
            {war && action(LABEL.ceasefire, ceasefireProblem(state, index), LABEL.ceasefireNote(percentWords(world.rules.peace.ceasefireChance(world, state, player, index))), () => onCommand({ type: 'proposeCeasefire', to: index }))}
            {war && action(LABEL.demand, mayDemand(world, state, war, player) ? null : 'progress', LABEL.demandNote, () => onDemand(index))}
          </ul>
          {!war && !isAlly && (
            <div>
              <h3>{LABEL.reasons}</h3>
              <dl className="facts">
                {reasons.flatMap(({ reason, value }) => [<dt key={reason}>{ALLIANCE_REASON_WORDS[reason]}</dt>, <dd key={`${reason}/value`}>{signed(value)}</dd>])}
              </dl>
            </div>
          )}
        </>
      )}
      <div className="buttons"><button type="button" onClick={onClose}>{TEXT.close}</button></div>
    </section>
  );
}
