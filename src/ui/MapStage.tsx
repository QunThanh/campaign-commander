import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type PointerEvent, type Ref } from 'react';
import type { Game } from '../core/game.ts';
import { placeAt } from '../core/places.ts';
import { boxOf, fit, grow, lodOf, panBy, resize, toScreen, toWorld, wheelFactor, zoomAt, type Limits, type View } from '../core/view.ts';
import { BattlePictures, battleKind } from '../render/battle/pictures.ts';
import { BattlePlay, NOTHING_WATCHED, type Watched } from '../render/battle/play.ts';
import { boxBetween, cardAt, corpsInBox } from '../render/cards.ts';
import type { Fight } from '../render/fights.ts';
import { MapLayer, type Marks } from '../render/mapLayer.ts';
import { MiniMap } from '../render/miniMap.ts';
import { Overlay } from '../render/overlay.ts';
import { SymbolSet } from '../render/symbols.ts';
import { Icon } from './art.tsx';
import { exposeForTests, packSource } from './bridge.ts';
import type { IconName } from './icons.ts';
import { isFreeSpace, isTaken, tapSpace, useButtonKey } from './keys.ts';
import { COVERED } from './layout.ts';
import type { ShortcutId } from './shortcuts.ts';
import type { RunningClock } from './runningClock.ts';
import { BATTLE_WORDS, TEXT } from './words.ts';

const DRAG_START = 6; // CSS pixels before a press becomes a drag
const PICK_REACH = 14; // CSS pixels around a centre that still pick the province
const KEY_PAN = 80;
const BUTTON_ZOOM = 1.5;
/** The most room the small map takes, in CSS pixels. */
const MINI = { w: 181, h: 232 };
const LEFT = 0;
const RIGHT = 2;
/** Adds a corps to the others: Cmd on a Mac, where Ctrl and a click are the right button, Ctrl elsewhere. */
const IS_MAC = navigator.userAgent.includes('Mac');
const EMPTY_VIEW: View = { x: 0, y: 0, k: 1, w: 0, h: 0 };

/** What a click hit. `corps` is only set for corps the player sees fully. */
export interface Picked { province: number | null; corps: number | null; isAdding: boolean }
/** A press of the mouse from where it began to where it is now, which moves the map or draws a box. */
interface Drag { startX: number; startY: number; x: number; y: number; moving: boolean; button: number; pans: boolean }
/** What the panels can ask of the map. */
export interface MapHandle {
  centreOn: (province: number) => void;
  /** Shows the fights of the last turn, and tells what there is to watch. To be called after every turn: it ends the scenes of the one before. */
  play: (fights: readonly Fight[]) => Watched;
}
interface Props {
  game: Game;
  /** Cards of corps on their way move with it. */
  clock: RunningClock | null;
  marks: Marks;
  /** The corps whose cards are pointed out. */
  corps: readonly number[];
  /** A click now chooses a province, so there is nothing to draw a box around: dragging moves the map. */
  isPicking: boolean;
  ref?: Ref<MapHandle>;
  onPick: (picked: Picked) => void;
  /** The own corps in a box the player drew. */
  onBox: (corps: number[]) => void;
  onEscape: () => void;
}

export function MapStage({ game, clock, marks, corps, isPicking, ref, onPick, onBox, onEscape }: Props) {
  const { bundle } = game;
  const { selected } = marks;
  const [failure, setFailure] = useState('');
  const [missing, setMissing] = useState<string[]>([]);

  const limits = useMemo<Limits>(() => ({ bounds: bundle.map.bounds, maxZoom: bundle.map.zoom.max }), [bundle]);
  const wholeMap = useMemo(() => grow(boxOf(Object.values(bundle.outlines).flat(2)) ?? bundle.map.bounds, 0.03), [bundle]);

  const miniSize = useMemo(() => {
    const [x0, y0, x1, y1] = wholeMap;
    const scale = Math.min(MINI.w / (x1 - x0), MINI.h / (y1 - y0));
    return { width: Math.round((x1 - x0) * scale), height: Math.round((y1 - y0) * scale) };
  }, [wholeMap]);

  const stageRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<View>(EMPTY_VIEW);
  const shownRef = useRef({ marks, corps: new Set(corps) as ReadonlySet<number> });
  const boxRef = useRef<HTMLDivElement>(null);
  /** Space while it is held: whether the map was moved with it. */
  const spaceRef = useRef<{ hasMoved: boolean } | null>(null);
  const cardsRef = useRef<Overlay['cards']>([]);
  const dragRef = useRef<Drag | null>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const frameBoxRef = useRef<HTMLElement>(null);
  const paintRef = useRef<() => void>(() => {});
  const frameRef = useRef(0);
  const beginRef = useRef<(fights: readonly Fight[]) => Watched>(() => NOTHING_WATCHED);

  /** Many events can arrive per frame; the map is painted once. */
  const requestPaint = useCallback(() => {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      paintRef.current();
    });
  }, []);

  const moveTo = useCallback((next: View) => {
    viewRef.current = next;
    requestPaint();
  }, [requestPaint]);

  /** Puts a province or sea zone in the middle of what the panels leave free. */
  const centreOn = useCallback((index: number) => {
    const place = placeAt(bundle.map, index);
    const view = viewRef.current;
    if (!place || view.w === 0) return;
    const [x, y] = [place.x - (view.w + COVERED) / view.k / 2, place.y - view.h / view.k / 2];
    moveTo(panBy({ ...view, x, y }, 0, 0, limits));
  }, [bundle, limits, moveTo]);
  const play = useCallback((fights: readonly Fight[]) => {
    const isStill = fights.length > 0 && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (isStill) return beginRef.current([]);
    const [view, box] = [viewRef.current, stageRef.current?.getBoundingClientRect()];
    // Nobody waits for a fight that a panel hides.
    return beginRef.current(fights.filter((fight) => {
      const place = placeAt(bundle.map, fight.place);
      if (!place || !box) return false;
      const [x, y] = toScreen(view, place.x, place.y);
      return !document.elementFromPoint(box.left + x, box.top + y)?.closest('.hud, .mini');
    }));
  }, [bundle]);
  useImperativeHandle(ref, () => ({ centreOn, play }), [centreOn, play]);

  const zoomCentre = useCallback((factor: number) => {
    const view = viewRef.current;
    moveTo(zoomAt(view, factor, view.w / 2, view.h / 2, limits));
  }, [limits, moveTo]);

  /** Shows the box between two points of the window, or hides it. */
  const drawBox = useCallback((drag: Drag | null) => {
    const [box, stage] = [boxRef.current, stageRef.current];
    if (!box || !stage) return;
    box.hidden = drag === null;
    if (!drag) return;
    const { left, top } = stage.getBoundingClientRect();
    const [x0, y0, x1, y1] = boxBetween(drag.startX - left, drag.startY - top, drag.x - left, drag.y - top);
    Object.assign(box.style, { left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` });
  }, []);

  const dropDrag = useCallback(() => {
    dragRef.current = null;
    drawBox(null);
  }, [drawBox]);

  /** Own corps between two points of the window. Without cards to touch, the middle of their province counts. */
  const corpsBetween = useCallback(({ startX, startY, x, y }: Drag): number[] => {
    const stage = stageRef.current;
    if (!stage) return [];
    const { left, top } = stage.getBoundingClientRect();
    const area = boxBetween(startX - left, startY - top, x - left, y - top);
    const view = viewRef.current;
    if (lodOf(view.k, bundle.map.zoom) !== 'far') return corpsInBox(cardsRef.current, area);
    return game.state.corps.flatMap(({ id, faction, at }) => {
      const place = placeAt(bundle.map, at);
      if (!place || faction !== game.state.player) return [];
      const [sx, sy] = toScreen(view, place.x, place.y);
      return sx >= area[0] && sy >= area[1] && sx <= area[2] && sy <= area[3] ? [id] : [];
    });
  }, [bundle, game]);

  const onPointerDown = useCallback((event: PointerEvent<HTMLDivElement>) => {
    const { button, clientX: x, clientY: y } = event;
    if (dragRef.current || (button !== LEFT && button !== RIGHT)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const isRight = button === RIGHT || (IS_MAC && event.ctrlKey);
    dragRef.current = { startX: x, startY: y, x, y, moving: false, button: isRight ? RIGHT : LEFT, pans: isRight || isPicking || spaceRef.current !== null };
  }, [isPicking]);

  const onPointerMove = useCallback((event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const [dx, dy] = [event.clientX - drag.x, event.clientY - drag.y];
    if (!drag.moving && Math.hypot(dx, dy) <= DRAG_START) return;
    const next = { ...drag, x: event.clientX, y: event.clientY, moving: true };
    dragRef.current = next;
    if (next.pans && spaceRef.current) spaceRef.current.hasMoved = true;
    if (next.pans) return moveTo(panBy(viewRef.current, dx, dy, limits));
    drawBox(next);
  }, [drawBox, limits, moveTo]);

  const onPointerUp = useCallback((event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dropDrag();
    if (!drag) return;
    if (drag.moving && !drag.pans) return onBox(corpsBetween(drag));
    if (drag.moving || drag.button !== LEFT) return;
    const box = event.currentTarget.getBoundingClientRect();
    const view = viewRef.current;
    const [sx, sy] = [event.clientX - box.left, event.clientY - box.top];
    const isAdding = IS_MAC ? event.metaKey : event.ctrlKey;
    const card = cardAt(cardsRef.current, sx, sy);
    if (card) return onPick({ province: card.province, corps: card.corps, isAdding });
    const [x, y] = toWorld(view, sx, sy);
    onPick({ province: game.provinceAt(x, y, PICK_REACH / view.k), corps: null, isAdding });
  }, [corpsBetween, dropDrag, game, onBox, onPick]);

  const onShowProvince = useCallback(() => {
    const id = bundle.map.provinces[selected ?? -1]?.id;
    const box = id ? boxOf((bundle.outlines[id] ?? []).flat()) : null;
    if (!box) return;
    // Fitted into the part of the window beside the panels.
    const view = viewRef.current;
    const beside = fit({ ...view, w: Math.max(1, view.w - COVERED) }, grow(box, 0.1), limits);
    moveTo(panBy({ ...beside, w: view.w, x: beside.x - COVERED / beside.k }, 0, 0, limits));
  }, [bundle, limits, moveTo, selected]);

  /** A press on the small map, or a drag over it, takes the camera there. */
  const onMiniPointer = useCallback((event: PointerEvent<HTMLDivElement>) => {
    if ((event.buttons & 1) === 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    const [x0, y0, x1, y1] = wholeMap;
    const view = viewRef.current;
    const x = x0 + ((event.clientX - box.left) / box.width) * (x1 - x0);
    const y = y0 + ((event.clientY - box.top) / box.height) * (y1 - y0);
    moveTo(panBy({ ...view, x: x - view.w / view.k / 2, y: y - view.h / view.k / 2 }, 0, 0, limits));
  }, [limits, moveTo, wholeMap]);

  useEffect(() => {
    shownRef.current = { marks, corps: new Set(corps) };
    requestPaint();
  }, [corps, marks, requestPaint]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !mapRef.current || !overlayRef.current || !miniRef.current) return;
    const symbols = new SymbolSet(packSource, bundle.symbolsDirs, bundle.style, bundle.campaign.era, () => {
      setMissing((known) => (known.length === symbols.missing.length ? known : [...symbols.missing]));
      requestPaint();
    });
    const pictures = new BattlePictures(packSource, bundle.symbolsDirs, battleKind(bundle), requestPaint);
    pictures.prepare([bundle.style.clothColor, bundle.style.enemyColor]);
    const mini = new MiniMap(miniRef.current, bundle, wholeMap);
    let layer: MapLayer;
    let overlay: Overlay;
    try {
      layer = new MapLayer(mapRef.current, game);
      overlay = new Overlay(overlayRef.current, game, symbols, new BattlePlay(bundle, pictures, BATTLE_WORDS));
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    paintRef.current = () => {
      const shown = shownRef.current;
      layer.draw(viewRef.current, shown.marks, devicePixelRatio);
      overlay.draw(viewRef.current, shown.marks, shown.corps, devicePixelRatio, clock?.share, performance.now());
      if (overlay.isPlaying) requestPaint();
      mini.draw(devicePixelRatio, { owner: game.state.owner, colors: game.state.factions.map(({ color }) => color) });
      const [left, top, width, height] = mini.frameOf(viewRef.current).map((share) => `${share * 100}%`);
      if (frameBoxRef.current) Object.assign(frameBoxRef.current.style, { left, top, width, height });
      cardsRef.current = overlay.cards;
    };
    beginRef.current = (fights) => {
      const watched = overlay.begin(fights, viewRef.current, performance.now());
      requestPaint();
      return watched;
    };
    const stopGame = game.subscribe(requestPaint);
    const stopClock = clock?.onFrame(() => {
      if (overlay.isMoving) requestPaint();
    });

    const measure = () => {
      const { clientWidth: w, clientHeight: h } = stage;
      if (w === 0 || h === 0) return;
      const view = viewRef.current;
      moveTo(view.w === 0 ? fit({ ...view, w, h }, bundle.map.home, limits) : resize(view, w, h, limits));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    measure();

    // Moving to a screen with another pixel density does not resize the stage.
    let density: MediaQueryList | null = null;
    const onDensityChange = () => {
      density?.removeEventListener('change', onDensityChange);
      density = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
      density.addEventListener('change', onDensityChange);
      requestPaint();
    };
    onDensityChange();

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = stage.getBoundingClientRect();
      moveTo(zoomAt(viewRef.current, wheelFactor(event), event.clientX - box.left, event.clientY - box.top, limits));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });

    const fonts = ['600 16px "Saira Condensed"', '700 16px "Saira Condensed"'].map((font) => document.fonts.load(font, 'ĐĂÂÊÔƠƯ'));
    void Promise.all(fonts).then(() => {
      overlay.fontsChanged();
      requestPaint();
    });
    exposeForTests({ game, moveTo, view: () => viewRef.current, missing: () => symbols.missing, cards: () => cardsRef.current });

    return () => {
      stage.removeEventListener('wheel', onWheel);
      density?.removeEventListener('change', onDensityChange);
      observer.disconnect();
      stopGame();
      stopClock?.();
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
      paintRef.current = () => {};
      beginRef.current = () => NOTHING_WATCHED;
      layer.dispose();
      exposeForTests(undefined);
    };
  }, [bundle, clock, game, limits, moveTo, requestPaint, wholeMap]);

  useEffect(() => {
    const pan = (dx: number, dy: number) => moveTo(panBy(viewRef.current, dx, dy, limits));
    const actions: Record<string, () => void> = {
      ArrowLeft: () => pan(KEY_PAN, 0),
      ArrowRight: () => pan(-KEY_PAN, 0),
      ArrowUp: () => pan(0, KEY_PAN),
      ArrowDown: () => pan(0, -KEY_PAN),
      Escape: () => (dragRef.current ? dropDrag() : onEscape()),
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const held = spaceRef.current;
      if (event.key !== ' ' || !held) return;
      spaceRef.current = null;
      event.preventDefault();
      // Held while the map was dragged, it only moved the map.
      if (!held.hasMoved && !dragRef.current) tapSpace();
    };
    const onBlur = () => {
      spaceRef.current = null;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (isFreeSpace(event)) {
        // It must not press the button that was used last.
        event.preventDefault();
        spaceRef.current ??= { hasMoved: false };
        return;
      }
      if (isTaken(event) && event.key !== 'Escape') return;
      const action = actions[event.key];
      if (!action) return;
      event.preventDefault();
      action();
    };
    addEventListener('keydown', onKeyDown);
    addEventListener('keyup', onKeyUp);
    addEventListener('blur', onBlur);
    return () => {
      removeEventListener('keydown', onKeyDown);
      removeEventListener('keyup', onKeyUp);
      removeEventListener('blur', onBlur);
    };
  }, [dropDrag, limits, moveTo, onEscape]);

  return (
    <>
      <div
        className="stage" ref={stageRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onPointerCancel={dropDrag} onLostPointerCapture={dropDrag} onContextMenu={(event) => event.preventDefault()}
      >
        <canvas ref={mapRef} data-layer="map" />
        <canvas ref={overlayRef} data-layer="overlay" tabIndex={-1} />
        <div className="shade" />
        <div ref={boxRef} className="select-box" hidden />
        {failure && <p className="failure" role="alert">{failure}</p>}
      </div>
      <aside className="mini" aria-label={TEXT.map.small}>
        <nav>
          <Tool shortcut="zoomOut" icon="minus" name={TEXT.map.zoomOut} onClick={() => zoomCentre(1 / BUTTON_ZOOM)} />
          <Tool shortcut="zoomIn" icon="plus" name={TEXT.map.zoomIn} onClick={() => zoomCentre(BUTTON_ZOOM)} />
          <Tool icon="magnifying-glass" name={TEXT.map.province} isOff={!bundle.map.provinces[selected ?? -1]} onClick={onShowProvince} />
          <Tool shortcut="home" icon="position-marker" name={TEXT.map.home} onClick={() => moveTo(fit(viewRef.current, bundle.map.home, limits))} />
          <Tool icon="world" name={TEXT.map.whole} onClick={() => moveTo(fit(viewRef.current, wholeMap, limits))} />
        </nav>
        <div className="small-map" style={miniSize} onPointerDown={onMiniPointer} onPointerMove={onMiniPointer}>
          <canvas ref={miniRef} />
          <i ref={frameBoxRef} />
        </div>
      </aside>
      {missing.length > 0 && <p className="missing" role="status">{TEXT.map.missing(missing.map((name) => `${name}.svg`))}</p>}
    </>
  );
}

interface ToolProps { shortcut?: ShortcutId; icon: IconName; name: string; isOff?: boolean; onClick: () => void }
function Tool({ shortcut, icon, name, isOff = false, onClick }: ToolProps) {
  const key = useButtonKey(shortcut, isOff, onClick);
  return <button type="button" {...key} className="plain" aria-label={name} data-tip={name} disabled={isOff} onClick={onClick}><Icon name={icon} /></button>;
}
