import { useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { realmCommand, type Command } from '../core/commands.ts';
import { Game } from '../core/game.ts';
import { provincesOf as landOf } from '../core/peace.ts';
import type { World } from '../core/rules.ts';
import { toSave } from '../core/save.ts';
import { holderOf, isSea, type GameState, type TurnEvent } from '../core/state.ts';
import { attackable } from '../core/march.ts';
import { stopReasons } from './clock.ts';
import type { SendAction } from '../core/targets.ts';
import { BundleContext } from './art.tsx';
import { createAutosave } from './autosave.ts';
import { saves } from './bridge.ts';
import { NOTHING_WATCHED } from '../render/battle/play.ts';
import { battleKind } from '../render/battle/pictures.ts';
import { fightsOf } from '../render/fights.ts';
import type { Marks } from '../render/mapLayer.ts';
import { tintsOf, type MapMode } from '../render/tints.ts';
import { demandOf, newDraft, newTerms, talksOf, toggleProvince, toggleTerm, viewDraft, viewTerms, type Draft, type TermsDraft } from './demand.ts';
import { Ending } from './ending/Ending.tsx';
import { groupOrder, groupTargets, nextIdle, sendAll } from './group.ts';
import { modeOf, slotOf } from './savedGames.ts';
import { ShortcutGate, useHintKey, useShortcut } from './keys.ts';
import { layoutOf } from './layout.ts';
import { MapStage, type MapHandle, type Picked } from './MapStage.tsx';
import { AnnexTable } from './panel/AnnexTable.tsx';
import { CorpsList } from './panel/CorpsList.tsx';
import { CorpsPanel } from './panel/CorpsPanel.tsx';
import { CountryPage } from './panel/CountryPage.tsx';
import { DisbandQuestion } from './panel/DisbandQuestion.tsx';
import { FactionPanel } from './panel/FactionPanel.tsx';
import { Fronts } from './panel/Fronts.tsx';
import { GroupPanel } from './panel/GroupPanel.tsx';
import { LogPanel } from './panel/LogPanel.tsx';
import { MapModes } from './panel/MapModes.tsx';
import { MenuPanel } from './panel/MenuPanel.tsx';
import { OrderBar, OrderHint } from './panel/OrderBar.tsx';
import { Act, Ask } from './panel/parts.tsx';
import { PeaceTable } from './panel/PeaceTable.tsx';
import { ProvincePanel } from './panel/ProvincePanel.tsx';
import { Rail } from './panel/Rail.tsx';
import { RealmQuestion } from './panel/RealmQuestion.tsx';
import { ReinforcePage } from './panel/ReinforcePage.tsx';
import { SailQuestion } from './panel/SailQuestion.tsx';
import { SceneCover } from './panel/SceneCover.tsx';
import { SeaPanel } from './panel/SeaPanel.tsx';
import { StopPopup, WaitingStop } from './panel/StopPopup.tsx';
import { TermsTable } from './panel/TermsTable.tsx';
import { TimeBar } from './panel/TimeBar.tsx';
import { TopBar } from './panel/TopBar.tsx';
import { WarQuestion } from './panel/WarQuestion.tsx';
import { RunningClock } from './runningClock.ts';
import { PreferencesContext } from './preferences.ts';
import { NOTHING_SELECTED, select, shownList, viewedOf, type AnnexDraft, type Selection } from './selection.ts';
import { useSettled } from './settled.ts';
import { SoundContext } from './soundBox.ts';
import { EFFECTS, newsSound, sceneCues, stopSound } from './soundOf.ts';
import { answersTo, gatherStops, isFromState, wantedStops, type Deed } from './stops.ts';
import { TurnLog } from './turnLog.ts';
import { createTurnRunner, spawnTurnWorker } from './turnRunner.ts';
import { useAftermath } from './useAftermath.ts';
import { useStops } from './useStops.ts';
import { OUTCOME_WORDS, refusalOf, refusalWords, sailQuestion, TEXT } from './words.ts';

/** Small games are worked out in a few milliseconds; without this pause a double click would end two turns. */
const SHORTEST_TURN = 500;
/** ms until the interface says that a turn is worked out which ended by itself. Before that nothing blinks, and a field keeps the focus. */
const SLOW_TURN = 150;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

interface Props { world: World; start: GameState; onExit: (world: World) => void }

function open(world: World, start: GameState) {
  const turns = createTurnRunner(world.bundle, spawnTurnWorker);
  const game = new Game(world, start, turns.run);
  const log = new TurnLog(game);
  const close = () => {
    log.dispose();
    turns.dispose();
  };
  return { game, log, close };
}

export function GameScreen({ world, start, onExit }: Props) {
  const [{ game, log, close }] = useState(() => open(world, start));
  const [selection, send] = useReducer(select, NOTHING_SELECTED);
  /** What the map shows. Every game begins with the countries. */
  const [mode, setMode] = useState<MapMode>('countries');
  const [problem, setProblem] = useState('');
  const [isEnding, setIsEnding] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const [isUnsaved, setIsUnsaved] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  /** How much of the ending is shown once the game is over. A game that was over when it was opened has been told already. */
  const [ending, setEnding] = useState<'all' | 'page' | null>(start.outcome ? 'page' : 'all');
  // State updates arrive too late to stop the second click of a double click.
  const endingRef = useRef<Promise<void> | null>(null);
  /** When the time last ended a turn by itself. */
  const turnedAtRef = useRef(-Infinity);
  const mapRef = useRef<MapHandle>(null);
  useSyncExternalStore(useCallback((listener) => game.subscribe(listener), [game]), () => game.revision);

  const autosave = useMemo(() => {
    const slot = slotOf(world.bundle.manifest.id, modeOf(start));
    const write = async (text: string) => {
      const isWritten = await saves.write(slot, text);
      if (isWritten) setIsUnsaved(false);
      return isWritten;
    };
    return createAutosave(write, () => setIsUnsaved(true));
  }, [start, world]);
  const save = useCallback(() => {
    const { state } = game;
    autosave.save(() => toSave(world.bundle, state));
  }, [autosave, game, world]);

  const { preferences, onPreferences } = useContext(PreferencesContext);
  // Read when something happens: a change of them must not begin anything anew.
  const preferencesRef = useRef(preferences);
  useEffect(() => {
    preferencesRef.current = preferences;
  }, [preferences]);

  const sounds = useContext(SoundContext);
  useEffect(() => {
    sounds?.prepare(EFFECTS);
    return () => sounds?.hush();
  }, [sounds]);
  const onNews = useCallback((events: readonly TurnEvent[]) => {
    const sound = newsSound(game.state.player, events);
    if (sound) sounds?.play(sound);
  }, [game, sounds]);

  const layout = useMemo(() => layoutOf(world.bundle), [world]);
  const { state, revision } = game;
  const { isHeld, isWatching, hold, release, begin, skip } = useAftermath();
  const pile = useStops(game, preferences.skipped);
  // Offers are read from the state, which is there before its battles have been watched.
  const stops = isHeld ? { ...pile, current: null, isShown: false } : pile;
  const { show: showStops, add: addStops } = stops;
  const { action, annex, confirmWar, confirmSail, draft, faction, realm, terms } = selection;
  const corps = state.corps.filter(({ id }) => selection.corps.includes(id));
  const isOwn = corps.length > 0 && corps.every((one) => one.faction === state.player);
  /** Provinces are picked on the map for a table that lies open. */
  const isDrafting = draft !== null || annex !== null || terms !== null;
  const sailing = confirmSail && isOwn ? sailQuestion(world, state, corps, confirmSail.action, confirmSail.to) : null;
  const isLocked = isEnding || state.outcome !== null;

  const demand = useMemo(() => (draft ? viewDraft(world, game.state, draft) : null), [draft, game, revision, world]);
  const openPart = demand?.parts.find(({ faction: one }) => one === draft?.tab);
  const talks = useMemo(() => (terms ? viewTerms(world, game.state, terms) : null), [game, revision, terms, world]);
  const targets = useMemo<ReadonlySet<number>>(() => {
    if (demand) return demand.addable;
    if (talks) return new Set([...talks.takeable, ...talks.giveable]);
    if (annex) return new Set(landOf(game.state, annex.of));
    if (!action || action === 'merge') return new Set();
    return groupTargets(world, game.state, game.state.corps.filter(({ id }) => selection.corps.includes(id)), action);
    // The state is replaced on every change, which `revision` counts.
  }, [action, annex, demand, game, revision, selection.corps, talks, world]);
  const viewed = viewedOf(selection, state);
  const tints = useMemo(() => tintsOf(world, game.state, mode, viewed), [game, mode, revision, viewed, world]);
  /** The country with a line around it: one that is open, and on the map of relations always the one they are of. */
  const country = mode === 'relations' ? viewed : faction;
  const marks = useMemo<Marks>(() => ({
    selected: isDrafting ? null : selection.province, targets, tone: isDrafting || action === 'move' ? 'move' : 'attack', country: isDrafting ? null : country,
    chosen: isDrafting ? new Set(openPart?.provinces ?? annex?.provinces ?? [...(talks?.terms.take ?? []), ...(talks?.terms.give ?? [])]) : undefined,
  }), [action, annex, country, isDrafting, openPart, selection.province, talks, targets]);

  /** Carries out what it can, and says why the rest was refused. Returns whether anything was done. */
  const run = useCallback((commands: readonly Command[]): boolean => {
    const known = game.events.length;
    const { done, refused } = sendAll((command) => game.dispatch(command), commands);
    setProblem(refusalWords(refused, commands.length));
    if (done === 0) return false;
    save();
    const news = game.events.slice(known);
    // They answer at once, and whoever says no is heard where it was asked.
    const refusals = news.flatMap((event) => refusalOf(game, event) ?? []);
    if (refusals.length > 0) setProblem(refusals.join(' '));
    const answers = wantedStops(gatherStops(game.state, answersTo(game.state.player, commands, news)).filter((stop) => !isFromState(stop)), preferencesRef.current.skipped);
    // A pop-up has a sound of its own.
    if (answers.length === 0) onNews(news);
    if (answers.length > 0) addStops(answers);
    return true;
  }, [addStops, game, onNews, save]);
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

  const onAnnex = useCallback((next: AnnexDraft | null) => {
    setProblem('');
    send({ type: 'annex', annex: next });
  }, []);

  const onTerms = useCallback((next: TermsDraft) => {
    setProblem('');
    send({ type: 'terms', terms: next });
  }, []);

  const onDemand = useCallback((from: number) => onDraft(newDraft(game.state.player, from)), [game, onDraft]);
  const onTalk = useCallback((to: number) => onTerms(newTerms(to)), [onTerms]);

  const onBox = useCallback((found: number[]) => {
    setProblem('');
    send({ type: 'boxed', corps: found, state: game.state });
  }, [game]);
  const onPick = useCallback(({ province, corps: card, isAdding }: Picked) => {
    if (draft) {
      if (province !== null && (openPart?.provinces.includes(province) || targets.has(province))) onDraft(toggleProvince(world, game.state, draft, province));
      return;
    }
    if (terms) {
      if (province !== null && targets.has(province)) onTerms(toggleTerm(game.state, terms, province));
      return;
    }
    if (annex) {
      if (province === null || !targets.has(province)) return;
      onAnnex({ of: annex.of, provinces: annex.provinces.includes(province) ? annex.provinces.filter((one) => one !== province) : [...annex.provinces, province] });
      return;
    }
    if (isAdding) {
      setProblem('');
      if (card !== null) send({ type: 'toggled', corps: card, state: game.state });
      return;
    }
    if (action === null || selection.corps.length === 0) {
      setProblem('');
      send({ type: 'picked', province, corps: card, mode, state: game.state });
      return;
    }
    if (action === 'merge' || province === null || !targets.has(province)) return;
    if (action === 'attack' && !attackable(game.state, game.state.player, province)) {
      send({ type: 'askWar', on: holderOf(game.state, province) - 1, attack: province });
      return;
    }
    sendCorps(action, province);
  }, [action, annex, draft, game, mode, onAnnex, onDraft, onTerms, openPart, selection.corps, sendCorps, targets, terms, world]);

  const onShow = useCallback((province: number) => {
    setProblem('');
    // Whoever is taken to a province wants to see that, whatever the map shows.
    send({ type: 'picked', province, corps: null, mode: 'countries', state: game.state });
    mapRef.current?.centreOn(province);
  }, [game]);
  const onCorps = useCallback((id: number) => {
    const found = game.state.corps.find((one) => one.id === id);
    if (!found) return;
    setProblem('');
    send({ type: 'picked', province: found.at, corps: id, mode: 'countries', state: game.state });
    mapRef.current?.centreOn(found.at);
  }, [game]);
  const onFaction = useCallback((faction: number) => send({ type: 'openFaction', faction }), []);

  const onDeclareWar = useCallback((call: readonly number[]) => {
    if (!confirmWar || !run([{ type: 'declareWar', on: confirmWar.on, call: [...call] }])) return;
    if (confirmWar.attack === null) return send({ type: 'done' });
    sendCorps('attack', confirmWar.attack);
  }, [confirmWar, run, sendCorps]);
  const onEscape = useCallback(() => {
    setProblem('');
    if (isMenuOpen) return setIsMenuOpen(false);
    send({ type: 'escape' });
  }, [isMenuOpen]);

  /** Shows the battles of a turn on the map and lets them be heard. Returns for how many ms. They are only there to look at: when that fails, the game goes on without them. */
  const showBattles = useCallback((old: GameState): number => {
    try {
      const { length, fights } = mapRef.current?.play(fightsOf(world, old, game.events, game.state)) ?? NOTHING_WATCHED;
      if (length > 0) sounds?.playScene(sceneCues(fights, battleKind(world.bundle)));
      return length;
    } catch (cause) {
      console.error(cause);
      return 0;
    }
  }, [game, sounds, world]);

  /** Ends the turn, which takes at least `shortest` ms. Whoever asks for it while a turn is being worked out waits for that one. */
  const finishTurn = useCallback((shortest: number): Promise<void> => {
    if (endingRef.current) return endingRef.current;
    const showEnding = setTimeout(() => setIsEnding(true), shortest > 0 ? 0 : SLOW_TURN);
    setHasFailed(false);
    const { events: before, state: old } = game;
    hold();
    const turn = game.endTurn().then((outcome) => {
      if (outcome !== 'done') {
        release();
        return outcome;
      }
      save();
      setProblem('');
      const wanted = wantedStops(gatherStops(game.state, stopReasons(game.state, game.events, before), game.events), preferencesRef.current.skipped);
      const isUrgent = wanted.length > 0 || game.state.outcome !== null;
      const { events } = game;
      const length = showBattles(old);
      showStops(wanted);
      // A pop-up has a sound of its own, and so has the end of the game.
      begin(length, isUrgent, () => {
        if (!isUrgent) onNews(events);
      });
      return outcome;
    }).catch((cause: unknown) => {
      // The turn itself is over. Whatever went wrong afterwards must not lock the game.
      console.error(cause);
      release();
      return null;
    });
    endingRef.current = Promise.all([turn, pause(shortest)]).then(([result]) => {
      clearTimeout(showEnding);
      endingRef.current = null;
      setIsEnding(false);
      setHasFailed(result === 'failed');
    });
    return endingRef.current;
  }, [begin, game, hold, onNews, release, save, showBattles, showStops]);
  const { calendar } = world.bundle.campaign;
  const clock = useMemo(() => (calendar ? new RunningClock(calendar.daysPerTurn, async () => {
    await finishTurn(0);
    turnedAtRef.current = performance.now();
  }) : null), [calendar, finishTurn]);
  const onEndTurn = useCallback(() => {
    // Meant for the turn that has just ended by itself.
    if (performance.now() - turnedAtRef.current < SHORTEST_TURN) return;
    void finishTurn(SHORTEST_TURN);
  }, [finishTurn]);

  /** What has been heard of the pop-ups of a turn. */
  const heardRef = useRef<{ turn: number; stops: Set<unknown>; hasRung: boolean }>({ turn: 0, stops: new Set(), hasRung: false });
  const shownStop = stops.isShown ? stops.current : null;
  useEffect(() => {
    if (!shownStop) return;
    const { turn } = game.state;
    if (heardRef.current.turn !== turn) heardRef.current = { turn, stops: new Set(), hasRung: false };
    const heard = heardRef.current;
    // Offers and votes are read from the state anew after every change.
    const id = isFromState(shownStop) ? `${shownStop.scene}/${shownStop.other}` : shownStop;
    if (heard.stops.has(id)) return;
    heard.stops.add(id);
    const sound = stopSound(shownStop, heard.hasRung);
    if (sound === 'stop') heard.hasRung = true;
    if (sound) sounds?.play(sound);
  }, [game, shownStop, sounds]);

  /** A question comes first: no key may act behind it. */
  const isAsking = isMenuOpen || isLeaving || isDrafting || confirmWar !== null || sailing !== null || selection.isDisbanding || selection.cancelling !== null || selection.leaving !== null || selection.realm !== null || stops.isShown || isWatching;
  const isOver = state.outcome !== null;
  // What waits for an answer comes before the time.
  const onToggle = () => (stops.current ? stops.reopen() : clock?.toggle());
  // With a calendar the bar of the time has this key.
  useShortcut('pause', clock || isLocked || isAsking ? null : stops.current ? stops.reopen : onEndTurn);
  useEffect(() => clock?.hold(isAsking || isEnding || isHeld), [clock, isAsking, isEnding, isHeld]);
  // It only runs on when the player says so.
  useEffect(() => {
    if (stops.isShown || isOver) clock?.stop();
  }, [clock, isOver, stops.isShown]);
  useEffect(() => {
    clock?.setSpeed(preferencesRef.current.speed);
    return clock?.subscribe(() => {
      if (clock.speed !== preferencesRef.current.speed) onPreferences({ speed: clock.speed });
    });
  }, [clock, onPreferences]);
  useEffect(() => {
    if (!clock) return;
    let { turn } = game.state;
    const leave = game.subscribe(() => {
      if (game.state.turn === turn) return;
      turn = game.state.turn;
      clock.startTurn();
    });
    const onHidden = () => {
      if (document.hidden) clock.stop();
    };
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      leave();
      document.removeEventListener('visibilitychange', onHidden);
      clock.dispose();
    };
  }, [clock, game]);
  useShortcut('nextIdle', isAsking ? null : () => {
    const next = nextIdle(game.state, selection.corps);
    if (next !== null) onCorps(next);
  });

  /** Read and closed: what was refused on it is over as well. */
  const onNextStop = () => {
    setProblem('');
    stops.next();
  };
  const onTax = () => {
    onFaction(state.player);
    send({ type: 'country', page: 'tax' });
  };
  /** An action of a pop-up: carried out at once, or a way to where it can be done, while the other pop-ups wait. */
  const onDeed = (deed: Deed) => {
    if (deed.type === 'command') {
      if (run(deed.commands)) stops.next();
      return;
    }
    if (deed.type === 'parley') {
      const parley = state.parleys.find(({ by, on }) => by === deed.by && on === deed.on);
      // It waits in the corner until the table is signed.
      stops.putAside();
      if (parley?.kind === 'demand') return onDraft(newDraft(state.player, deed.on, deed.by));
      return parley && onTerms(talksOf(parley));
    }
    stops.leave();
    setProblem('');
    if (deed.type === 'centre') return onShow(deed.province);
    if (deed.type === 'corps') return onCorps(deed.corps);
    if (deed.type === 'country') return onFaction(deed.faction);
    if (deed.type === 'terms') return onTalk(deed.faction);
    if (deed.type === 'raise') {
      onShow(deed.province);
      return send({ type: 'page', page: 'raise' });
    }
    if (deed.type === 'army') {
      if (shownList(selection) !== 'army') send({ type: 'list', list: 'army' });
      return;
    }
    onTax();
  };

  const onSign = (signed: Draft) => {
    const demand = demandOf(world, state, signed);
    onCommand(signed.parley === null ? { type: 'demandPeace', from: signed.from, demand } : { type: 'answerParley', by: signed.parley, on: signed.from, accept: true, demand });
  };

  /** Something done in a pop-up, which stays: that of a vote until no province is left to be won over. */
  const onOffer = (command: Command) => {
    const { scene, other: of } = stops.current ?? {};
    if (run([command]) && scene === 'vote' && !game.state.ballots.some((ballot) => ballot.by === game.state.player && ballot.of === of)) stops.next();
  };

  const onLeave = useCallback(async () => {
    clock?.stop();
    setIsMenuOpen(false);
    if (await autosave.flush()) return onExit(world);
    setIsLeaving(true);
  }, [autosave, clock, onExit, world]);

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
  const hasKeys = useHintKey();
  const list = shownList(selection);
  const onClose = () => {
    setProblem('');
    send({ type: 'picked', province: null, corps: null, mode, state: game.state });
  };
  const renderList = () => {
    if (list === 'army') return <CorpsList game={game} onCorps={onCorps} onClose={onClose} />;
    return list && <LogPanel game={game} log={log} startTurn={start.turn} onShow={onShow} onClose={onClose} />;
  };
  const renderDetails = () => {
    if (draft && demand) {
      return (
        <PeaceTable
          game={game} draft={draft} view={demand} isLocked={isLocked} onDraft={onDraft} onCancel={onEscape}
          onSign={() => onSign(draft)}
        />
      );
    }
    if (terms && talks) return <TermsTable key={terms.to} game={game} draft={terms} view={talks} isLocked={isLocked} onDraft={onTerms} onOffer={() => onCommand(terms.parley === null ? { type: 'negotiate', to: terms.to, terms: talks.terms } : { type: 'answerParley', by: terms.parley, on: terms.to, accept: true, terms: talks.terms })} onCancel={onEscape} />;
    if (annex) return <AnnexTable key={annex.of} game={game} annex={annex} isLocked={isLocked} onAnnex={onAnnex} onAsk={() => onCommand({ type: 'annex', of: annex.of, provinces: [...annex.provinces] })} onCancel={onEscape} />;
    const onCancelling = (province: number | null) => send({ type: 'askCancel', province });
    const onCloseCountry = () => send({ type: 'closeFaction' });
    if (faction === state.player) {
      return (
        <CountryPage
          game={game} clock={clock} page={selection.country} building={selection.building} cancelling={selection.cancelling} isLocked={isLocked} onRun={(command) => run([command])} onShow={(province) => mapRef.current?.centreOn(province)}
          onPage={(page) => { setProblem(''); send({ type: 'country', page }); }} onBuilding={(building) => { setProblem(''); send({ type: 'building', building }); }} onCancelling={onCancelling} onFaction={onFaction} onClose={onCloseCountry}
        />
      );
    }
    if (faction !== null) {
      return (
        <FactionPanel
          game={game} faction={faction} isLeaving={selection.leaving === faction} isLocked={isLocked} onCommand={onCommand} onLeaving={(isAsked) => send({ type: 'askLeave', faction: isAsked ? faction : null })} onFaction={onFaction} onClose={onCloseCountry}
          onAnnex={() => onAnnex({ of: faction, provinces: landOf(state, faction) })} onOffer={(command) => run([command])}
          onRealm={(act) => { setProblem(''); send({ type: 'askRealm', act, on: faction }); }}
          onWar={(on) => send({ type: 'askWar', on, attack: null })} onDemand={onDemand} onTerms={onTalk}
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
        game={game} clock={clock} province={selection.province} page={selection.page} isCancelling={selection.cancelling === selection.province} isLocked={isLocked} onCommand={onCommand} onRun={(command) => run([command])} onTax={onTax} onCancelling={onCancelling} onCorps={onCorps} onFaction={onFaction}
        onPage={(page) => send({ type: 'page', page })} onClose={onClose}
      />
    );
  };

  return (
    <BundleContext value={world.bundle}><ShortcutGate value={!isAsking}>
      <main className={hasKeys ? 'game-screen show-keys' : 'game-screen'} style={layout} inert={!isSettled}>
        <MapStage ref={mapRef} game={game} clock={clock} marks={marks} tints={tints} corps={selection.corps} isPicking={isDrafting} onPick={onPick} onBox={onBox} onEscape={onEscape}>
          <MapModes mode={mode} isOwn={viewed === state.player} onMode={setMode} />
        </MapStage>
        <div className="hud">
          {renderList()}
          {renderDetails()}
          <Fronts game={game} open={selection.front} isLocked={isLocked} onFront={(id) => { setProblem(''); send({ type: 'front', id }); }} onCommand={onCommand} onDemand={onDemand} onTerms={onTalk} onFaction={onFaction} />
          <Rail game={game} log={log} open={list} onList={(next) => { setProblem(''); send({ type: 'list', list: next }); }} />
          <TopBar game={game} clock={clock} isEnding={isEnding} onEndTurn={onEndTurn} onCountry={() => (faction === state.player ? send({ type: 'closeFaction' }) : onFaction(state.player))} onMenu={() => setIsMenuOpen(!isMenuOpen)} />
          {clock && <TimeBar clock={clock} isLocked={isOver} onToggle={onToggle} />}
          <WaitingStop game={game} stops={stops} />
          <div className="notices">
            {isMenuOpen && <MenuPanel hasTime={clock !== null} onExit={onLeave} onClose={() => setIsMenuOpen(false)} />}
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
            {confirmWar && <WarQuestion key={confirmWar.on} game={game} on={confirmWar.on} isLocked={isLocked} onYes={onDeclareWar} onNo={onEscape} />}
            {realm && <RealmQuestion game={game} act={realm.act} on={realm.on} isLocked={isLocked} onYes={() => onCommand(realmCommand(realm.act, realm.on))} onNo={onEscape} />}
            {confirmSail && sailing && <SailQuestion question={sailing} onYes={() => sendCorps(confirmSail.action, confirmSail.to, true)} onNo={onEscape} />}
            {selection.isDisbanding && isOwn && corps[0] && <DisbandQuestion game={game} corps={corps[0]} onYes={() => onCommand({ type: 'disband', corps: corps[0]?.id ?? -1 })} onNo={onEscape} />}
            {!confirmWar && !sailing && isOwn && action && <OrderHint game={game} corps={corps} action={action} targets={targets.size} onCommands={onCommands} onCancel={() => onAction(null)} />}
          </div>
        </div>
        {!isLeaving && !isMenuOpen && <StopPopup game={game} stops={{ ...stops, next: onNextStop }} problem={problem} canRun={clock !== null} isLocked={isLocked} onOffer={onOffer} onDeed={onDeed} onRun={() => clock?.toggle()} />}
        {isWatching && <SceneCover onSkip={skip} />}
        {state.outcome && ending && !isHeld && <Ending game={game} isSeen={ending === 'page'} onMap={onMap} onExit={onEndExit} />}
      </main>
    </ShortcutGate></BundleContext>
  );
}
