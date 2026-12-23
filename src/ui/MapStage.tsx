import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type PointerEvent, type ReactNode, type Ref } from 'react';
import type { Game } from '../core/game.ts';
import type { Box, Point } from '../core/packs/types.ts';
import { fit, lodOf, panBy, resize, toWorld, wheelFactor, zoomAt, type Limits, type Lod, type View } from '../core/view.ts';
import { cardAt } from '../render/cards.ts';
import { MapLayer, type Marks } from '../render/mapLayer.ts';
import { Overlay } from '../render/overlay.ts';
import { SymbolSet } from '../render/symbols.ts';
import { exposeForTests, packSource } from './bridge.ts';
import { TEXT } from './words.ts';

const DRAG_START = 6; // CSS pixels before a press becomes a drag
const PICK_REACH = 14; // CSS pixels around a centre that still pick the province
const KEY_PAN = 80;
const KEY_ZOOM = 1.25;
const BUTTON_ZOOM = 1.5;
const EMPTY_VIEW: View = { x: 0, y: 0, k: 1, w: 0, h: 0 };

const boxOf = (points: Point[]): Box | null => {
  if (points.length === 0) return null;
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return box;
};
const grow = ([x0, y0, x1, y1]: Box, share: number): Box => {
  const dx = (x1 - x0) * share;
  const dy = (y1 - y0) * share;
  return [x0 - dx, y0 - dy, x1 + dx, y1 + dy];
};

/** What a click hit. `corps` is only set for corps the player sees fully. */
export interface Picked { province: number | null; corps: number | null }
interface Drag { x: number; y: number; moving: boolean }
/** What the panels can ask of the map. */
export interface MapHandle { centreOn: (province: number) => void }
interface Props {
  game: Game;
  marks: Marks;
  /** The corps whose card is pointed out. */
  corps: number | null;
  ref?: Ref<MapHandle>;
  onPick: (picked: Picked) => void;
  onEscape: () => void;
  onExit: () => void;
  children?: ReactNode;
}

export function MapStage({ game, marks, corps, ref, onPick, onEscape, onExit, children }: Props) {
  const { bundle } = game;
  const { selected } = marks;
  const [lod, setLod] = useState<Lod>('mid');
  const [failure, setFailure] = useState('');
  const [missing, setMissing] = useState<string[]>([]);

  const limits = useMemo<Limits>(() => ({ bounds: bundle.map.bounds, maxZoom: bundle.map.zoom.max }), [bundle]);
  const wholeMap = useMemo(() => grow(boxOf(Object.values(bundle.outlines).flat(2)) ?? bundle.map.bounds, 0.03), [bundle]);

  const stageRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<View>(EMPTY_VIEW);
  const shownRef = useRef({ marks, corps });
  const cardsRef = useRef<Overlay['cards']>([]);
  const dragRef = useRef<Drag | null>(null);
  const paintRef = useRef<() => void>(() => {});
  const frameRef = useRef(0);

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
    setLod(lodOf(next.k, bundle.map.zoom));
    requestPaint();
  }, [bundle, requestPaint]);

  const centreOn = useCallback((index: number) => {
    const province = bundle.map.provinces[index];
    const view = viewRef.current;
    if (!province || view.w === 0) return;
    const [x, y] = [province.x - view.w / view.k / 2, province.y - view.h / view.k / 2];
    moveTo(panBy({ ...view, x, y }, 0, 0, limits));
  }, [bundle, limits, moveTo]);
  useImperativeHandle(ref, () => ({ centreOn }), [centreOn]);

  const zoomCentre = useCallback((factor: number) => {
    const view = viewRef.current;
    moveTo(zoomAt(view, factor, view.w / 2, view.h / 2, limits));
  }, [limits, moveTo]);

  const onPointerDown = useCallback((event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { x: event.clientX, y: event.clientY, moving: false };
  }, []);

  const onPointerMove = useCallback((event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moving && Math.hypot(dx, dy) <= DRAG_START) return;
    dragRef.current = { x: event.clientX, y: event.clientY, moving: true };
    moveTo(panBy(viewRef.current, dx, dy, limits));
  }, [limits, moveTo]);

  const onPointerUp = useCallback((event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.moving) return;
    const box = event.currentTarget.getBoundingClientRect();
    const view = viewRef.current;
    const [sx, sy] = [event.clientX - box.left, event.clientY - box.top];
    const card = cardAt(cardsRef.current, sx, sy);
    if (card) return onPick({ province: card.province, corps: card.corps });
    const [x, y] = toWorld(view, sx, sy);
    onPick({ province: game.provinceAt(x, y, PICK_REACH / view.k), corps: null });
  }, [game, onPick]);

  const onPointerCancel = useCallback(() => {
    dragRef.current = null;
  }, []);

  const onShowProvince = useCallback(() => {
    const id = bundle.map.provinces[selected ?? -1]?.id;
    const box = id ? boxOf((bundle.outlines[id] ?? []).flat()) : null;
    if (box) moveTo(fit(viewRef.current, grow(box, 0.1), limits));
  }, [bundle, limits, moveTo, selected]);

  useEffect(() => {
    shownRef.current = { marks, corps };
    requestPaint();
  }, [corps, marks, requestPaint]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !mapRef.current || !overlayRef.current) return;
    const symbols = new SymbolSet(packSource, bundle.symbolsDirs, bundle.style, bundle.campaign.era, () => {
      setMissing((known) => (known.length === symbols.missing.length ? known : [...symbols.missing]));
      requestPaint();
    });
    let layer: MapLayer;
    let overlay: Overlay;
    try {
      layer = new MapLayer(mapRef.current, game);
      overlay = new Overlay(overlayRef.current, game, symbols);
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    paintRef.current = () => {
      const shown = shownRef.current;
      layer.draw(viewRef.current, shown.marks, devicePixelRatio);
      overlay.draw(viewRef.current, shown.corps, devicePixelRatio);
      cardsRef.current = overlay.cards;
    };
    const stopGame = game.subscribe(requestPaint);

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
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
      paintRef.current = () => {};
      layer.dispose();
      exposeForTests(undefined);
    };
  }, [bundle, game, limits, moveTo, requestPaint]);

  useEffect(() => {
    const pan = (dx: number, dy: number) => moveTo(panBy(viewRef.current, dx, dy, limits));
    const actions: Record<string, () => void> = {
      ArrowLeft: () => pan(KEY_PAN, 0),
      ArrowRight: () => pan(-KEY_PAN, 0),
      ArrowUp: () => pan(0, KEY_PAN),
      ArrowDown: () => pan(0, -KEY_PAN),
      '+': () => zoomCentre(KEY_ZOOM),
      '=': () => zoomCentre(KEY_ZOOM),
      '-': () => zoomCentre(1 / KEY_ZOOM),
      Escape: onEscape,
    };
    const onKeyDown = (event: KeyboardEvent) => {
      // Keys belong to a field that is typed in while it has focus; shortcuts belong to the system.
      const isTyping = event.target instanceof HTMLInputElement && event.target.type !== 'checkbox';
      if (isTyping || event.metaKey || event.ctrlKey || event.altKey) return;
      const action = actions[event.key];
      if (!action) return;
      event.preventDefault();
      action();
    };
    addEventListener('keydown', onKeyDown);
    return () => removeEventListener('keydown', onKeyDown);
  }, [limits, moveTo, onEscape, zoomCentre]);

  return (
    <section className="map-stage">
      <div className="map-area">
        <div className="stage" ref={stageRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}>
          <canvas ref={mapRef} data-layer="map" />
          <canvas ref={overlayRef} data-layer="overlay" tabIndex={-1} />
          {failure && <p className="failure" role="alert">{failure}</p>}
          {missing.length > 0 && <p className="notice" role="status">{TEXT.map.missing(missing.map((name) => `${name}.svg`))}</p>}
        </div>
        <p className="lod">{TEXT.map.levels[lod]}</p>
        {children}
      </div>
      <div className="toolbar">
        <button type="button" onClick={onExit}>{TEXT.map.exit}</button>
        <button type="button" onClick={() => moveTo(fit(viewRef.current, wholeMap, limits))}>{TEXT.map.whole}</button>
        <button type="button" onClick={() => moveTo(fit(viewRef.current, bundle.map.home, limits))}>{TEXT.map.home}</button>
        <button type="button" disabled={selected === null} onClick={onShowProvince}>{TEXT.map.province}</button>
        <button type="button" aria-label={TEXT.map.zoomOut} onClick={() => zoomCentre(1 / BUTTON_ZOOM)}>−</button>
        <button type="button" aria-label={TEXT.map.zoomIn} onClick={() => zoomCentre(BUTTON_ZOOM)}>+</button>
      </div>
    </section>
  );
}
