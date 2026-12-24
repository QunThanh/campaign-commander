import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import type { Command } from '../core/commands.ts';
import { Game } from '../core/game.ts';
import type { World } from '../core/rules.ts';
import { toSave } from '../core/save.ts';
import { holderOf, type GameState } from '../core/state.ts';
import { attackable } from '../core/march.ts';
import type { SendAction } from '../core/targets.ts';
import { createAutosave } from './autosave.ts';
import { saves } from './bridge.ts';
import type { Marks } from '../render/mapLayer.ts';
import { toggleProvince, viewDraft, type Draft } from './demand.ts';
import { GameOver } from './GameOver.tsx';
import { groupOrder, groupTargets, sendAll } from './group.ts';
import { MapStage, type MapHandle, type Picked } from './MapStage.tsx';
import { CorpsList } from './panel/CorpsList.tsx';
import { CorpsPanel } from './panel/CorpsPanel.tsx';
import { FactionPanel } from './panel/FactionPanel.tsx';
import { GroupPanel } from './panel/GroupPanel.tsx';
import { LogPanel } from './panel/LogPanel.tsx';
import { Offers } from './panel/Offers.tsx';
import { OrderBar } from './panel/OrderBar.tsx';
import { PeaceTable } from './panel/PeaceTable.tsx';
import { ProvincePanel } from './panel/ProvincePanel.tsx';
import { TopBar } from './panel/TopBar.tsx';
import { WarsPanel } from './panel/WarsPanel.tsx';
import { WarQuestion } from './panel/WarQuestion.tsx';
import { NOTHING_SELECTED, select, type Selection } from './selection.ts';
import { createTurnRunner, spawnTurnWorker } from './turnRunner.ts';
import { refusalWords, TEXT } from './words.ts';

/** Small games are worked out in a few milliseconds; without this pause a double click would end two turns. */
const SHORTEST_TURN = 500;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

interface Props { world: World; start: GameState; onExit: (world: World) => void }

function open(world: World, start: GameState) {
  const turns = createTurnRunner(world.bundle, spawnTurnWorker);
  return { game: new Game(world, start, turns.run), close: turns.dispose };
}

export function GameScreen({ world, start, onExit }: Props) {
  const [{ game, close }] = useState(() => open(world, start));
  const [selection, send] = useReducer(select, NOTHING_SELECTED);
  const [problem, setProblem] = useState('');
  const [isEnding, setIsEnding] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const [isUnsaved, setIsUnsaved] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  // State updates arrive too late to stop the second click of a double click.
  const endingRef = useRef(false);
  const mapRef = useRef<MapHandle>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useSyncExternalStore(useCallback((listener) => game.subscribe(listener), [game]), () => game.revision);

  const autosave = useMemo(() => {
    const { bundle } = world;
    const write = async (text: string) => {
      const isWritten = await saves.write(bundle.manifest.id, text);
      if (isWritten) setIsUnsaved(false);
      return isWritten;
    };
    return createAutosave(write, () => setIsUnsaved(true));
  }, [world]);
  const save = useCallback(() => {
    const { state } = game;
    autosave.save(() => toSave(world.bundle, state));
  }, [autosave, game, world]);

  const { state, revision } = game;
  const { action, confirmWar, draft, faction } = selection;
  const corps = state.corps.filter(({ id }) => selection.corps.includes(id));
  const isOwn = corps.length > 0 && corps.every((one) => one.faction === state.player);
  const isDrafting = draft !== null;
  const isLocked = isEnding || state.outcome !== null;

  const demand = useMemo(() => (draft ? viewDraft(world, game.state, draft) : null), [draft, game, revision, world]);
  const targets = useMemo<ReadonlySet<number>>(() => {
    if (demand) return demand.addable;
    if (!action || action === 'merge') return new Set();
    return groupTargets(world, game.state, game.state.corps.filter(({ id }) => selection.corps.includes(id)), action);
    // The state is replaced on every change, which `revision` counts.
  }, [action, demand, game, revision, selection.corps, world]);
  const marks = useMemo<Marks>(() => ({
    selected: draft ? null : selection.province, targets, tone: draft || action === 'move' ? 'move' : 'attack', chosen: draft ? new Set(draft.provinces) : undefined,
  }), [action, draft, selection.province, targets]);

  /** Carries out what it can, and says why the rest was refused. Returns whether anything was done. */
  const run = useCallback((commands: readonly Command[]): boolean => {
    const { done, refused } = sendAll((command) => game.dispatch(command), commands);
    setProblem(refusalWords(refused, commands.length));
    if (done === 0) return false;
    save();
    return true;
  }, [game, save]);
  const onCommands = useCallback((commands: readonly Command[]) => {
    if (run(commands)) send({ type: 'done' });
  }, [run]);
  const onCommand = useCallback((command: Command) => onCommands([command]), [onCommands]);
  /** Sends every selected corps that can go. */
  const sendCorps = useCallback((type: SendAction, to: number) =>
    groupOrder(game.state.corps.filter(({ id }) => selection.corps.includes(id)), { type, to }), [game, selection.corps]);
  const onAction = useCallback((next: Selection['action']) => {
    setProblem('');
    send({ type: 'action', action: next });
  }, []);

  const onDraft = useCallback((next: Draft | null) => {
    setProblem('');
    send({ type: 'draft', draft: next });
  }, []);

  const onBox = useCallback((found: number[]) => {
    setProblem('');
    send({ type: 'boxed', corps: found, state: game.state });
  }, [game]);
  const onPick = useCallback(({ province, corps: card, isAdding }: Picked) => {
    if (draft) {
      if (province !== null && (draft.provinces.includes(province) || targets.has(province))) onDraft(toggleProvince(world, game.state, draft, province));
      return;
    }
    if (isAdding) {
      setProblem('');
      if (card !== null) send({ type: 'toggled', corps: card, state: game.state });
      return;
    }
    if (action === null || selection.corps.length === 0) {
      setProblem('');
      send({ type: 'picked', province, corps: card });
      return;
    }
    if (action === 'merge' || province === null || !targets.has(province)) return;
    if (action === 'attack' && !attackable(game.state, game.state.player, province)) {
      send({ type: 'askWar', on: holderOf(game.state, province) - 1, attack: province });
      return;
    }
    onCommands(sendCorps(action, province));
  }, [action, draft, game, onCommands, onDraft, selection.corps, sendCorps, targets, world]);

  const onShow = useCallback((province: number) => {
    setProblem('');
    send({ type: 'picked', province, corps: null });
    mapRef.current?.centreOn(province);
  }, []);
  const onCorps = useCallback((id: number) => {
    const found = game.state.corps.find((one) => one.id === id);
    if (!found) return;
    setProblem('');
    send({ type: 'picked', province: found.at, corps: id });
    mapRef.current?.centreOn(found.at);
  }, [game]);
  const onFaction = useCallback((faction: number) => send({ type: 'openFaction', faction }), []);

  const onDeclareWar = useCallback(() => {
    if (!confirmWar || !run([{ type: 'declareWar', on: confirmWar.on }])) return;
    if (confirmWar.attack !== null) run(sendCorps('attack', confirmWar.attack));
    send({ type: 'done' });
  }, [confirmWar, run, sendCorps]);
  const onEscape = useCallback(() => {
    setProblem('');
    send({ type: 'escape' });
  }, []);

  const onEndTurn = useCallback(async () => {
    if (endingRef.current) return;
    endingRef.current = true;
    setIsEnding(true);
    setHasFailed(false);
    const turn = game.endTurn().then((outcome) => {
      if (outcome === 'done') save();
      return outcome;
    });
    const [result] = await Promise.all([turn, pause(SHORTEST_TURN)]);
    endingRef.current = false;
    setIsEnding(false);
    setHasFailed(result === 'failed');
  }, [game, save]);

  const onLeave = useCallback(async () => {
    if (await autosave.flush()) return onExit(world);
    setIsLeaving(true);
  }, [autosave, onExit, world]);

  useEffect(() => close, [close]);
  useEffect(() => game.subscribe(() => send({ type: 'stateChanged', state: game.state })), [game]);
  // A selected corps that marches changes the province, but nobody has chosen anything then.
  const chosenProvince = selection.corps.length === 0 ? selection.province : null;
  // What was just chosen is at the top, while the click may have been far below.
  useEffect(() => {
    // Not returned: scrollTo() gives a promise, which React would take for a clean-up function.
    void panelRef.current?.scrollTo(0, 0);
  }, [confirmWar, faction, isDrafting, isLeaving, selection.corps, chosenProvince]);
  // A new game is on disk before its first turn.
  useEffect(save, [save]);

  const renderDetails = () => {
    if (faction !== null) {
      return (
        <FactionPanel
          game={game} faction={faction} isLocked={isLocked} onCommand={onCommand} onFaction={onFaction} onClose={() => send({ type: 'closeFaction' })}
          onWar={(on) => send({ type: 'askWar', on, attack: null })} onDemand={(from) => onDraft({ from, provinces: [], men: 0 })}
        />
      );
    }
    if (corps.length > 1) return <GroupPanel game={game} corps={corps} onCorps={onCorps} />;
    if (corps[0]) return <CorpsPanel game={game} corps={corps[0]} />;
    if (selection.province === null) return <p className="muted">{TEXT.game.pick}</p>;
    return <ProvincePanel game={game} province={selection.province} isLocked={isLocked} onCommand={onCommand} onCorps={onCorps} onFaction={onFaction} />;
  };

  return (
    <main className="game-screen">
      <MapStage ref={mapRef} game={game} marks={marks} corps={selection.corps} isPicking={isDrafting || (action !== null && action !== 'merge')} onPick={onPick} onBox={onBox} onEscape={onEscape} onExit={onLeave}>
        {isUnsaved && <p className="notice" role="alert">{TEXT.game.unsaved}</p>}
        {isOwn && !draft && faction === null && (
          <OrderBar game={game} corps={corps} action={action} targets={targets.size} isLocked={isLocked} onAction={onAction} onCommands={onCommands} />
        )}
      </MapStage>
      <aside className="side">
        <TopBar game={game} isEnding={isEnding} hasFailed={hasFailed} onEndTurn={onEndTurn} />
        <GameOver game={game} onExit={onLeave} />
        {problem && <p className="problem refused" role="alert">{problem}</p>}
        <div className="panel" ref={panelRef}>
          {isLeaving && (
            <section className="question" role="alertdialog" aria-label={TEXT.game.leaving}>
              <p>{TEXT.game.leavingQuestion}</p>
              <div className="buttons">
                <button type="button" className="danger" onClick={() => onExit(world)}>{TEXT.game.leave}</button>
                <button type="button" onClick={() => setIsLeaving(false)}>{TEXT.game.stay}</button>
              </div>
            </section>
          )}
          <Offers game={game} isLocked={isLocked} onCommand={onCommand} />
          {confirmWar && <WarQuestion game={game} on={confirmWar.on} onYes={onDeclareWar} onNo={onEscape} />}
          {draft && demand && (
            <PeaceTable
              game={game} draft={draft} view={demand} isLocked={isLocked} onDraft={onDraft} onCancel={onEscape}
              onSign={() => onCommand({ type: 'demandPeace', from: draft.from, demand: { provinces: draft.provinces, men: draft.men } })}
            />
          )}
          {!draft && renderDetails()}
          <LogPanel game={game} startTurn={start.turn} onShow={onShow} />
          <WarsPanel game={game} onFaction={onFaction} />
          <CorpsList game={game} selected={selection.corps} onCorps={onCorps} />
        </div>
      </aside>
    </main>
  );
}
