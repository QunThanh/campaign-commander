import { useState, type CSSProperties } from 'react';
import type { Command } from '../../core/commands.ts';
import { seatsOf } from '../../core/council.ts';
import { helpedBy, warBetween } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import { pointsOf } from '../../core/spoils.ts';
import { frontsOf, nextFront, type Front } from '../fronts.ts';
import { useButtonKey } from '../keys.ts';
import { callRows } from '../odds.ts';
import { percentWords, pointWords, signWords, TEXT } from '../words.ts';
import { Bar } from './Bar.tsx';
import { CallRows } from './CallRows.tsx';
import { CouncilRows } from './CouncilRows.tsx';
import { SignedFlag } from './Pacts.tsx';
import { Act, FlagOf, Head, Panel } from './parts.tsx';
import { PeaceActs, waitOf } from './PeaceActs.tsx';

interface Props {
  game: Game;
  /** The war that is open in the small panel. */
  open: string | null;
  isLocked: boolean;
  onFront: (id: string | null) => void;
  onCommand: (command: Command) => void;
  onDemand: (faction: number) => void;
  onTerms: (faction: number) => void;
  onFaction: (faction: number) => void;
}

const { wars: LABEL } = TEXT;
const signOf = ({ on, since }: Front) => ({ kind: 'war' as const, on, count: since });
const reaching = (share: number) => ({ '--at': percentWords(share) }) as CSSProperties;

/** The wars of the player beside the small map. A click on one opens how far it has come and what would end it. */
export function Fronts(props: Props) {
  const fronts = frontsOf(props.game.world, props.game.state);
  return fronts.length > 0 ? <Wars {...props} fronts={fronts} /> : null;
}

function Wars({ fronts, ...props }: Props & { fronts: readonly Front[] }) {
  const { game, open, onFront } = props;
  const { player } = game.state;
  const key = useButtonKey('wars', false, () => onFront(nextFront(fronts, open)));
  const shown = fronts.find(({ id }) => id === open);
  return (
    <div className="wars">
      {shown && <Talk key={shown.id} {...props} front={shown} />}
      <section className="fronts" aria-label={LABEL.name} {...key}>
        {/* The newest comes first and stands beside the small map; the oldest go up into the next row. */}
        {[...fronts].reverse().map((front) => {
          const { id, on, leader, ours, theirs, canDemand, punished } = front;
          const name = game.state.factions[on]?.name ?? '?';
          const kind = punished === null ? 'front' : 'front punish';
          return (
            <button
              key={id} type="button" className={canDemand ? `${kind} ready` : kind} aria-pressed={id === open} title={punished !== null ? (punished === player ? TEXT.tyranny.alliance : TEXT.tyranny.against(name)) : leader === null ? undefined : LABEL.helped(game.state.factions[leader]?.name ?? '?', name)} aria-description={canDemand ? LABEL.enough : undefined}
              aria-label={LABEL.front(name, percentWords(ours), percentWords(theirs))} onClick={() => onFront(id)}
            >
              <SignedFlag game={game} sign={signOf(front)} />
              {punished !== null && <span className="kind">{TEXT.tyranny.kind}</span>}
              <span className="share"><b className="ours">{percentWords(ours)}</b><b className="theirs">{percentWords(theirs)}</b></span>
              <span className="two"><i className="ours" style={reaching(ours)} /><i className="theirs" style={reaching(theirs)} /></span>
            </button>
          );
        })}
      </section>
    </div>
  );
}

/** One war: how far each side has come, and the ways to end it. */
function Talk({ game, front, isLocked, onFront, onCommand, onDemand, onTerms, onFaction }: Props & { front: Front }) {
  const { state, bundle, world } = game;
  const { on, leader, ours, theirs, goals, weary, punished } = front;
  const isPunished = punished === state.player;
  const [called, setCalled] = useState<number[]>([]);
  // Nobody can be called to a punishment.
  const rows = leader === null && punished === null ? callRows(world, state, on) : [];
  const war = leader === null ? undefined : warBetween(state, leader, on);
  const own = leader === null ? warBetween(state, state.player, on) : undefined;
  const chief = state.factions[leader ?? -1]?.name ?? '?';
  const name = state.factions[on]?.name ?? '?';
  const punishing = own && isPunished ? helpedBy(state, own, 0).length : 0;
  const note = [...(isPunished ? [TEXT.tyranny.led(name, punishing)] : punished !== null ? [TEXT.tyranny.ledBy(leader === null ? TEXT.calls.you.toLocaleLowerCase('vi') : chief)] : leader === null ? [] : [LABEL.helped(chief, name)]), ...(leader === null ? [signWords(signOf(front))] : [])].join('. ');
  const [most, least] = [Math.max(...goals), Math.min(...goals)].map(percentWords) as [string, string];
  const reached = (now: number, goal: number) => (punished === null ? percentWords(now) : TEXT.tyranny.needs(percentWords(now), percentWords(goal)));
  const { wearyAfter, wearyPerTurn } = bundle.balance.peace;
  const [ourMarks, theirMarks] = goals.map((at) => [{ at, name: LABEL.enough }]);
  return (
    <Panel place="talk" name={LABEL.with(name)} about={on}>
      <Head title={isPunished ? TEXT.tyranny.alliance : name} note={note} flag={<FlagOf game={game} faction={on} />} onClose={() => onFront(null)} />
      <div className="body">
        <Bar name={punished !== null && !isPunished ? TEXT.tyranny.ours : LABEL.ours} value={ours} text={reached(ours, goals[0])} marks={ourMarks ?? []} />
        <Bar name={isPunished ? TEXT.tyranny.theirs : LABEL.theirs} value={theirs} text={reached(theirs, goals[1])} marks={theirMarks ?? []} isBad />
        {wearyPerTurn > 0 && <p className="muted">{LABEL.weary(percentWords(weary), wearyAfter, percentWords(wearyPerTurn))}</p>}
        {punished !== null && <p className="muted">{isPunished ? TEXT.tyranny.goals(most, least) : TEXT.tyranny.goalsOf(name, most, least)}</p>}
        {war && <p>{LABEL.points(pointWords(pointsOf(world, state, war, state.player)))}</p>}
        {war && <p className="muted">{LABEL.leader(chief)}</p>}
        <div className="buttons">
          {leader === null && <PeaceActs game={game} faction={on} isLocked={isLocked} onCommand={onCommand} onDemand={onDemand} onTerms={onTerms} />}
          <Act name={LABEL.see} onClick={() => onFaction(on)} />
        </div>
        {leader === null && <p className="muted">{LABEL.tickets(state.factions[state.player]?.tickets ?? 0)}</p>}
        {own && <CouncilRows game={game} seats={seatsOf(world, state, own, state.player, null)} wait={waitOf(state, own, state.player)} />}
        {rows.some(({ isVassal }) => !isVassal) && (
          <>
            <CallRows game={game} rows={rows} called={called} isLocked={isLocked} onCalled={setCalled} />
            <Act name={TEXT.calls.send} icon="shaking-hands" isOff={isLocked || called.length === 0} onClick={() => { setCalled([]); onCommand({ type: 'callAllies', on, allies: called }); }} />
          </>
        )}
      </div>
    </Panel>
  );
}
