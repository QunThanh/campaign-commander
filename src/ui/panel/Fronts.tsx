import type { CSSProperties } from 'react';
import type { Command } from '../../core/commands.ts';
import type { Game } from '../../core/game.ts';
import { frontsOf, nextFront, type Front } from '../fronts.ts';
import { useButtonKey } from '../keys.ts';
import { percentWords, signWords, TEXT } from '../words.ts';
import { Bar } from './Bar.tsx';
import { SignedFlag } from './Pacts.tsx';
import { Act, FlagOf, Head, Panel } from './parts.tsx';
import { PeaceActs } from './PeaceActs.tsx';

interface Props {
  game: Game;
  /** The enemy whose war is open in the small panel. */
  open: number | null;
  isLocked: boolean;
  onFront: (on: number | null) => void;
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
  const key = useButtonKey('wars', false, () => onFront(nextFront(fronts, open)));
  const shown = fronts.find(({ on }) => on === open);
  return (
    <div className="wars">
      {shown && <Talk {...props} front={shown} />}
      <section className="fronts" aria-label={LABEL.name} {...key}>
        {/* The newest comes first and stands beside the small map; the oldest go up into the next row. */}
        {[...fronts].reverse().map((front) => {
          const { on, ours, theirs, canDemand } = front;
          return (
            <button
              key={on} type="button" className={canDemand ? 'front ready' : 'front'} aria-pressed={on === open} aria-description={canDemand ? LABEL.enough : undefined}
              aria-label={LABEL.front(game.state.factions[on]?.name ?? '?', percentWords(ours), percentWords(theirs))} onClick={() => onFront(on)}
            >
              <SignedFlag game={game} sign={signOf(front)} />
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
  const { state, bundle } = game;
  const { on, ours, theirs } = front;
  const name = state.factions[on]?.name ?? '?';
  const marks = [{ at: bundle.balance.peace.demandAt, name: LABEL.enough }];
  return (
    <Panel place="talk" name={LABEL.with(name)} about={on}>
      <Head title={name} note={signWords(signOf(front))} flag={<FlagOf game={game} faction={on} />} onClose={() => onFront(null)} />
      <div className="body">
        <Bar name={LABEL.ours} value={ours} text={percentWords(ours)} marks={marks} />
        <Bar name={LABEL.theirs} value={theirs} text={percentWords(theirs)} marks={marks} isBad />
        <div className="buttons">
          <PeaceActs game={game} faction={on} isLocked={isLocked} onCommand={onCommand} onDemand={onDemand} onTerms={onTerms} />
          <Act name={LABEL.see} onClick={() => onFaction(on)} />
        </div>
        <p className="muted">{LABEL.tickets(state.factions[state.player]?.tickets ?? 0)}</p>
      </div>
    </Panel>
  );
}
