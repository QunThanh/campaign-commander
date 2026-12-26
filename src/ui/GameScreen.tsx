import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { realmCommand, type Command } from '../core/commands.ts';
import { Game } from '../core/game.ts';
import type { World } from '../core/rules.ts';
import { toSave } from '../core/save.ts';
import { holderOf, isSea, type GameState } from '../core/state.ts';
import { attackable } from '../core/march.ts';
import type { SendAction } from '../core/targets.ts';
import { BundleContext } from './art.tsx';
import { createAutosave } from './autosave.ts';
import { saves } from './bridge.ts';
import type { Marks } from '../render/mapLayer.ts';
import { toggleProvince, viewDraft, type Draft } from './demand.ts';
import { Ending } from './ending/Ending.tsx';
import { groupOrder, groupTargets, sendAll } from './group.ts';
import { LAYOUT } from './layout.ts';
import { MapStage, type MapHandle, type Picked } from './MapStage.tsx';
import { CorpsList } from './panel/CorpsList.tsx';
import { CorpsPanel } from './panel/CorpsPanel.tsx';
import { CountryPage } from './panel/CountryPage.tsx';
import { CountriesPanel } from './panel/CountriesPanel.tsx';
import { DisbandQuestion } from './panel/DisbandQuestion.tsx';
import { FactionPanel } from './panel/FactionPanel.tsx';
import { GroupPanel } from './panel/GroupPanel.tsx';
import { LogPanel } from './panel/LogPanel.tsx';
import { MenuPanel } from './panel/MenuPanel.tsx';
import { Offers } from './panel/Offers.tsx';
import { OrderBar, OrderHint } from './panel/OrderBar.tsx';
import { Act, Ask } from './panel/parts.tsx';
import { PeaceTable } from './panel/PeaceTable.tsx';
import { ProvincePanel } from './panel/ProvincePanel.tsx';
import { Rail } from './panel/Rail.tsx';
import { RealmQuestion } from './panel/RealmQuestion.tsx';
import { ReinforcePage } from './panel/ReinforcePage.tsx';
import { SailQuestion } from './panel/SailQuestion.tsx';
import { SeaPanel } from './panel/SeaPanel.tsx';
import { TopBar } from './panel/TopBar.tsx';
import { WarsPanel } from './panel/WarsPanel.tsx';
import { WarQuestion } from './panel/WarQuestion.tsx';
import { NOTHING_SELECTED, select, shownList, type Selection } from './selection.ts';
import { useSettled } from './settled.ts';
import { createTurnRunner, spawnTurnWorker } from './turnRunner.ts';
import { OUTCOME_WORDS, refusalWords, sailQuestion, TEXT } from './words.ts';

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
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  /** How much of the ending is shown once the game is over. A game that was over when it was opened has been told already. */
  const [ending, setEnding] = useState<'all' | 'page' | null>(start.outcome ? 'page' : 'all');
  // State updates arrive too late to stop the second click of a double click.
  const endingRef = useRef(false);
  const mapRef = useRef<MapHandle>(null);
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
  const { action, confirmWar, confirmSail, draft, faction, realm } = selection;
  const corps = state.corps.filter(({ id }) => selection.corps.includes(id));
  const isOwn = corps.length > 0 && corps.every((one) => one.faction === state.player);
  const isDrafting = draft !== null;
  const sailing = confirmSail && isOwn ? sailQuestion(world, state, corps, confirmSail.action, confirmSail.to) : null;
  const isLocked = isEnding || state.outcome !== null;

  const demand = useMemo(() => (draft ? viewDraft(world, game.state, draft) : null), [draft, game, revision, world]);
  const targets = useMemo<ReadonlySet<number>>(() => {
    if (demand) return demand.addable;
    if (!action || action === 'merge') return new Set();
    return groupTargets(world, game.state, game.state.corps.filter(({ id }) => selection.corps.includes(id)), action);
    // The state is replaced on every change, which `revision` counts.
  }, [action, demand, game, revision, selection.corps, world]);
  const marks = useMemo<Marks>(() => ({
    selected: draft ? null : selection.province, targets, tone: draft || action === 'move' ? 'move' : 'attack', chosen: draft ? new Set(draft.provinces) : undefined, country: draft ? null : faction,
  }), [action, draft, faction, selection.province, targets]);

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
  /** Sends every selected corps that can go. Whoever has to go by sea is asked about first, unless that is `agreed`. */
  const sendCorps = useCallback((type: SendAction, to: number, agreed = false) => {
    const chosen = game.state.corps.filter(({ id }) => selection.corps.includes(id));
    if (!agreed && type !== 'bombard' && sailQuestion(world, game.state, chosen, type, to)) {
      send({ type: 'askSail', action: type, to });
      return;
    }
    onCommands(groupOrder(chosen, { type, to }));
  }, [game, onCommands, selection.corps, world]);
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
    sendCorps(action, province);
  }, [action, draft, game, onDraft, selection.corps, sendCorps, targets, world]);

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
    if (confirmWar.attack === null) return send({ type: 'done' });
    sendCorps('attack', confirmWar.attack);
  }, [confirmWar, run, sendCorps]);
  const onEscape = useCallback(() => {
    setProblem('');
    if (isMenuOpen) return setIsMenuOpen(false);
    send({ type: 'escape' });
  }, [isMenuOpen]);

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

  /** A question comes first: Space must not end the turn behind it. */
  const isAsking = isMenuOpen || isLeaving || isDrafting || confirmWar !== null || sailing !== null || selection.isDisbanding || selection.cancelling !== null || selection.leaving !== null || selection.realm !== null;
  const onSpace = useCallback(() => {
    if (!isLocked && !isAsking) void onEndTurn();
  }, [isAsking, isLocked, onEndTurn]);

  const onLeave = useCallback(async () => {
    setIsMenuOpen(false);
    if (await autosave.flush()) return onExit(world);
    setIsLeaving(true);
  }, [autosave, onExit, world]);

  const onMap = useCallback(() => setEnding(null), []);
  // Whoever cannot be saved is asked about in the game itself.
  const onEndExit = useCallback(() => {
    setEnding(null);
    void onLeave();
  }, [onLeave]);

  useEffect(() => close, [close]);
  useEffect(() => game.subscribe(() => send({ type: 'stateChanged', world, state: game.state })), [game, world]);
  // A new game is on disk before its first turn.
  useEffect(save, [save]);

  const isSettled = useSettled();
  const list = shownList(selection);
  const onClose = () => {
    setProblem('');
    send({ type: 'picked', province: null, corps: null });
  };
  const renderList = () => {
    if (list === 'army') return <CorpsList game={game} onCorps={onCorps} onClose={onClose} />;
    if (list === 'countries') return <CountriesPanel game={game} onFaction={onFaction} onClose={onClose} />;
    if (list === 'wars') return <WarsPanel game={game} onFaction={onFaction} onClose={onClose} />;
    return list && <LogPanel game={game} startTurn={start.turn} onShow={onShow} onClose={onClose} />;
  };
  const renderDetails = () => {
    if (draft && demand) {
      return (
        <PeaceTable
          game={game} draft={draft} view={demand} isLocked={isLocked} onDraft={onDraft} onCancel={onEscape}
          onSign={() => onCommand({ type: 'demandPeace', from: draft.from, demand: { provinces: draft.provinces, men: draft.men, money: draft.money, vassal: draft.vassal } })}
        />
      );
    }
    const onCancelling = (province: number | null) => send({ type: 'askCancel', province });
    const onCloseCountry = () => send({ type: 'closeFaction' });
    if (faction === state.player) {
      return (
        <CountryPage
          game={game} page={selection.country} building={selection.building} cancelling={selection.cancelling} isLocked={isLocked} onRun={(command) => run([command])} onShow={(province) => mapRef.current?.centreOn(province)}
          onPage={(page) => { setProblem(''); send({ type: 'country', page }); }} onBuilding={(building) => { setProblem(''); send({ type: 'building', building }); }} onCancelling={onCancelling} onClose={onCloseCountry}
        />
      );
    }
    if (faction !== null) {
      return (
        <FactionPanel
          game={game} faction={faction} isLeaving={selection.leaving === faction} isLocked={isLocked} onCommand={onCommand} onLeaving={(isAsked) => send({ type: 'askLeave', faction: isAsked ? faction : null })} onFaction={onFaction} onClose={onCloseCountry}
          onRealm={(act) => { setProblem(''); send({ type: 'askRealm', act, on: faction }); }}
          onWar={(on) => send({ type: 'askWar', on, attack: null })} onDemand={(from) => onDraft({ from, provinces: [], men: 0, money: 0, vassal: false })}
        />
      );
    }
    const orders = isOwn && <OrderBar game={game} corps={corps} action={action} isLocked={isLocked} onAction={onAction} onCommands={onCommands} onDisband={() => send({ type: 'askDisband' })} onReinforce={() => send({ type: 'page', page: 'reinforce' })} />;
    if (corps.length > 1) return <GroupPanel game={game} corps={corps} onCorps={onCorps} onClose={onClose}>{orders}</GroupPanel>;
    if (corps[0] && selection.page === 'reinforce') return <ReinforcePage key={corps[0].id} game={game} corps={corps[0]} isLocked={isLocked} onCommand={onCommand} onBack={() => send({ type: 'page', page: null })} onClose={onClose} />;
    if (corps[0]) return <CorpsPanel game={game} corps={corps[0]} onClose={onClose}>{orders}</CorpsPanel>;
    if (selection.province === null) return null;
    if (isSea(state, selection.province)) return <SeaPanel game={game} zone={selection.province} onCorps={onCorps} onClose={onClose} />;
    return (
      <ProvincePanel
        game={game} province={selection.province} page={selection.page} isCancelling={selection.cancelling === selection.province} isLocked={isLocked} onCommand={onCommand} onCancelling={onCancelling} onCorps={onCorps} onFaction={onFaction}
        onPage={(page) => send({ type: 'page', page })} onClose={onClose}
      />
    );
  };

  return (
    <BundleContext value={world.bundle}>
      <main className="game-screen" style={LAYOUT} inert={!isSettled}>
        <MapStage ref={mapRef} game={game} marks={marks} corps={selection.corps} isPicking={isDrafting || (action !== null && action !== 'merge')} onPick={onPick} onBox={onBox} onEscape={onEscape} onSpace={onSpace} />
        <div className="hud">
          {renderList()}
          {renderDetails()}
          <Rail game={game} open={list} onList={(next) => { setProblem(''); send({ type: 'list', list: next }); }} />
          <TopBar game={game} isEnding={isEnding} onEndTurn={onEndTurn} onFaction={onFaction} onMenu={() => setIsMenuOpen(!isMenuOpen)} />
          <div className="notices">
            {isMenuOpen && <MenuPanel onExit={onLeave} onClose={() => setIsMenuOpen(false)} />}
            {isLeaving && (
              <Ask icon="cancel" name={TEXT.game.leaving} title={TEXT.game.leaving} text={TEXT.game.leavingQuestion}>
                <Act name={TEXT.game.stay} onClick={() => setIsLeaving(false)} />
                <Act name={TEXT.game.leave} kind="danger" onClick={() => onExit(world)} />
              </Ask>
            )}
            {state.outcome && !ending && (
              <Ask icon={state.outcome === 'won' ? 'crown' : 'cancel'} name={TEXT.game.over} role="status" title={TEXT.game[state.outcome]} text={OUTCOME_WORDS[state.outcome](state.turn)}>
                <Act name={TEXT.setup.back} kind="main" onClick={onLeave} />
                <Act name={TEXT.ending.page} onClick={() => setEnding('page')} />
              </Ask>
            )}
            {isUnsaved && <p className="notice bad" role="alert">{TEXT.game.unsaved}</p>}
            {hasFailed && <p className="notice bad" role="alert">{TEXT.game.turnFailed}</p>}
            {problem && <p className="notice bad" role="alert">{problem}</p>}
            {confirmWar && <WarQuestion game={game} on={confirmWar.on} onYes={onDeclareWar} onNo={onEscape} />}
            {realm && <RealmQuestion game={game} act={realm.act} on={realm.on} isLocked={isLocked} onYes={() => onCommand(realmCommand(realm.act, realm.on))} onNo={onEscape} />}
            {confirmSail && sailing && <SailQuestion question={sailing} onYes={() => sendCorps(confirmSail.action, confirmSail.to, true)} onNo={onEscape} />}
            {selection.isDisbanding && isOwn && corps[0] && <DisbandQuestion game={game} corps={corps[0]} onYes={() => onCommand({ type: 'disband', corps: corps[0]?.id ?? -1 })} onNo={onEscape} />}
            {!confirmWar && !sailing && isOwn && action && <OrderHint game={game} corps={corps} action={action} targets={targets.size} onCommands={onCommands} onCancel={() => onAction(null)} />}
            <Offers game={game} isLocked={isLocked} onCommand={onCommand} />
          </div>
        </div>
        {state.outcome && ending && <Ending game={game} isSeen={ending === 'page'} onMap={onMap} onExit={onEndExit} />}
      </main>
    </BundleContext>
  );
}
