import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Command } from '../../core/commands.ts';
import type { Game } from '../../core/game.ts';
import { seatsOf } from '../../core/council.ts';
import { lordOf, warBetween } from '../../core/diplomacy.ts';
import { mirrored } from '../../core/settlement.ts';
import type { Terms } from '../../core/state.ts';
import { EventPicture, Icon } from '../art.tsx';
import { hasModifier, ShortcutContext } from '../keys.ts';
import { callRows, oddsOf } from '../odds.ts';
import { useSettled } from '../settled.ts';
import { needsAnswer, stopActs, type Deed, type Stop } from '../stops.ts';
import { STOP_GRACE, type Stops } from '../useStops.ts';
import { keyWords, stopActWords, stopWords, TEXT } from '../words.ts';
import { BallotRows } from './BallotRows.tsx';
import { CallRows } from './CallRows.tsx';
import { CouncilRows } from './CouncilRows.tsx';
import { Odds } from './Odds.tsx';
import { Act, Corners, FlagOf } from './parts.tsx';
import { waitOf } from './PeaceActs.tsx';
import { Party, TyrannyBar } from './Tyranny.tsx';

/** The picture of an event under the flags of the two countries. Where nobody else has a part in it, land without a lord lends its colour. */
function Picture({ game: { state, bundle }, stop: { scene, other } }: { game: Game; stop: Stop }) {
  const colorOf = (faction: number | null) => state.factions[faction ?? -1]?.color ?? bundle.style.unowned;
  return <EventPicture scene={scene} ours={colorOf(state.player)} theirs={colorOf(other)} />;
}

interface SideProps { game: Game; faction: number; note: string; isThem?: boolean; onDeed: (deed: Deed) => void }
const Side = ({ game, faction, note, isThem = false, onDeed }: SideProps) => {
  const name = game.state.factions[faction]?.name ?? '?';
  return (
    <button type="button" className={isThem ? 'side them' : 'side'} aria-label={name} onClick={() => onDeed({ type: 'country', faction })}>
      <FlagOf game={game} faction={faction} /><span>{name}<small>{note}</small></span>
    </button>
  );
};

/** Somebody has declared war on the player: how strong both sides are, and who can be called for help. */
function Defence({ game, on, isLocked, onCommand }: { game: Game; on: number; isLocked: boolean; onCommand: (command: Command) => void }) {
  const { world, state } = game;
  const [called, setCalled] = useState<number[]>([]);
  const rows = useMemo(() => callRows(world, state, on), [on, state, world]);
  const onSend = () => {
    setCalled([]);
    onCommand({ type: 'callAllies', on, allies: called });
  };
  return (
    <>
      <Odds game={game} on={on} odds={oddsOf(world, state, on, called)} />
      {rows.some(({ isVassal }) => !isVassal) && (
        <>
          <CallRows game={game} rows={rows} called={called} isLocked={isLocked} onCalled={setCalled} />
          <div className="send"><Act name={TEXT.calls.send} icon="shaking-hands" isOff={isLocked || called.length === 0} onClick={onSend} /></div>
        </>
      )}
    </>
  );
}

/** How the side of `main` will vote on what is on offer, seen from its own side. */
function Council({ game, main, on, terms }: { game: Game; main: number; on: number; terms: Terms | null }) {
  const { world, state } = game;
  const war = warBetween(state, main, on);
  return war ? <CouncilRows game={game} seats={seatsOf(world, state, war, main, terms)} wait={waitOf(state, war, main)} /> : null;
}

interface Props {
  game: Game;
  stops: Stops;
  /** Why the last action was refused. */
  problem: string;
  /** Whether the days can go on once the last one is closed. */
  canRun: boolean;
  isLocked: boolean;
  /** Something done in the pop-up that leaves it open: winning over a province that has voted against joining, or calling allies. */
  onOffer: (command: Command) => void;
  onDeed: (deed: Deed) => void;
  onRun: () => void;
}

/** What has just stopped the time: a moving picture, what it means, and what can be done about it at once. */
export function StopPopup(props: Props) {
  const { stops, game } = props;
  const { current } = stops;
  if (!current || !stops.isShown) return null;
  // Another event is another pop-up, which takes the focus and settles anew.
  return <Popup key={`${game.state.turn}/${stops.at}/${current.scene}/${current.other}/${current.on}`} {...props} stop={current} />;
}

function Popup({ game, stops, stop, problem, canRun, isLocked, onOffer, onDeed, onRun }: Props & { stop: Stop }) {
  const { state, world } = game;
  const { other } = stop;
  const offer = stop.scene === 'offer' ? state.peaceOffers.find(({ from }) => from === other) : undefined;
  const parley = stop.scene === 'parley' ? state.parleys.find(({ by, on }) => by === other && on === stop.on) : undefined;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const isReady = useSettled(null, STOP_GRACE);
  const pauseKey = useContext(ShortcutContext).pause;
  const { title, text, figures, votes = [], party, tyrant = null } = useMemo(() => stopWords(game, stop), [game, state, stop]);
  const acts = useMemo(() => stopActs(world, state, stop), [state, stop, world]);

  // As a modal dialog it takes the focus from everything behind it, and closing gives it back.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    // Not a button: Space goes on to the next one and must not press anything.
    titleRef.current?.focus();
    return () => dialog.close();
  }, []);

  const isOffer = needsAnswer(stop);
  const isLast = stops.at === stops.count - 1;
  const onClose = isOffer ? stops.putAside : stops.next;
  const onGoOn = () => {
    if (isOffer) return;
    stops.next();
    if (isLast && canRun) onRun();
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Cmd or Ctrl belongs to the system, and held down it shows the keys.
      if (hasModifier(event) || event.key === 'Meta' || event.key === 'Control') return;
      event.stopImmediatePropagation();
      if (event.key === 'Tab') return;
      const act = acts[['Digit1', 'Digit2', 'Digit3'].indexOf(event.code.replace('Numpad', 'Digit'))];
      const action = event.key === 'Escape' ? onClose : event.code === pauseKey ? onGoOn : act ? () => onDeed(act.deed) : null;
      if (!action && isReady) return;
      event.preventDefault();
      if (isReady && !event.repeat) action?.();
    };
    addEventListener('keydown', onKeyDown, { capture: true });
    return () => removeEventListener('keydown', onKeyDown, { capture: true });
  });

  const theirNote = other !== null && lordOf(state, other) === state.player ? TEXT.stops.vassal : '';
  return (
    <dialog
      className="veil" ref={dialogRef} role="alertdialog" aria-labelledby="stop-title" onCancel={(event) => event.preventDefault()}
      onClickCapture={(event) => { if (!isReady) event.stopPropagation(); }}
    >
      <section className="event" data-ready={isReady}>
        <div className="picture"><Picture game={game} stop={stop} /></div>
        <div className="sides">
          <Side game={game} faction={state.player} note={TEXT.stops.you} onDeed={onDeed} />
          {other !== null && <Side game={game} faction={other} note={theirNote} isThem onDeed={onDeed} />}
        </div>
        <div className="tell">
          <h2 id="stop-title" ref={titleRef} tabIndex={-1}>{title}</h2>
          <p>{text}</p>
          {votes.length > 0 && <ul className="votes">{votes.map(({ name, note }) => <li key={name}><Icon name="check" /><span>{name}</span><b>{note}</b></li>)}</ul>}
          {problem && <p className="problem" role="alert">{problem}</p>}
          {figures.length > 0 && <dl className="figures">{figures.map(({ name, value, isBad }) => <div key={name}><dt>{name}</dt><dd className={isBad ? 'bad' : undefined}>{value}</dd></div>)}</dl>}
          {tyrant !== null && <TyrannyBar game={game} faction={tyrant} name={tyrant === state.player ? undefined : TEXT.tyranny.of(state.factions[tyrant]?.name ?? '?')} />}
          {stop.scene === 'punished' && other !== null && warBetween(state, other, state.player) && <Odds game={game} on={other} odds={oddsOf(world, state, other, [])} names={[TEXT.calls.you, party && party.rows.length > 1 ? TEXT.tyranny.side : (state.factions[other]?.name ?? '?')]} />}
          {stop.scene === 'vote' && other !== null && <BallotRows game={game} of={other} isLocked={isLocked} onCommand={onOffer} />}
          {offer && <Council game={game} main={state.player} on={offer.from} terms={offer.terms && mirrored(offer.terms)} />}
          {parley && parley.kind !== 'demand' && <Council game={game} main={parley.by} on={parley.on} terms={parley.terms} />}
          {stop.scene === 'war' && other !== null && warBetween(state, other, state.player) && <Defence game={game} on={other} isLocked={isLocked} onCommand={onOffer} />}
          {stop.scene === 'call' && other !== null && stop.on !== undefined && <Odds game={game} on={stop.on} by={other} odds={oddsOf(world, state, stop.on, [state.player], other)} names={party && [TEXT.tyranny.withYou, state.factions[stop.on]?.name ?? '?']} />}
          {/* Last, since it may be long: the strength above has to be in sight. */}
          {party && <Party game={game} {...party} />}
        </div>
        {acts.length > 0 && (
          <div className="acts">
            {acts.map((act, i) => {
              const { name, note } = stopActWords(game, stop, act);
              return <button key={act.id} type="button" className={`act ${act.kind ?? ''}`} data-key={i + 1} onClick={() => onDeed(act.deed)}><span>{name}{note && <small>{note}</small>}</span></button>;
            })}
          </div>
        )}
        <footer>
          {stops.count > 1 && <span>{TEXT.stops.count(stops.at + 1, stops.count)}</span>}
          <span className="right">
            <button type="button" data-key="Esc" onClick={onClose}>{isOffer ? TEXT.stops.aside : !isLast ? TEXT.stops.next : canRun ? TEXT.stops.stay : TEXT.close}</button>
            {!isOffer && isLast && canRun && <button type="button" data-key={keyWords(pauseKey)} onClick={onGoOn}>{TEXT.stops.run}</button>}
          </span>
        </footer>
        <Corners />
      </section>
    </dialog>
  );
}

/** What has been put aside waits here, and opens again. */
export function WaitingStop({ game, stops }: { game: Game; stops: Stops }) {
  const { current } = stops;
  if (!current || stops.isShown) return null;
  const left = stops.count - stops.at;
  return (
    <button type="button" className="waiting" onClick={stops.reopen}>
      <span className="thumb"><Picture game={game} stop={current} /></span>
      <span><b>{stopWords(game, current).title}</b><small>{current.scene === 'parley' ? TEXT.stops.agreed : needsAnswer(current) ? TEXT.stops.unanswered : TEXT.stops.left(left)}</small></span>
    </button>
  );
}
