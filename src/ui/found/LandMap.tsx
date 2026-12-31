import { memo, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { joinable } from '../../core/founding.ts';
import type { Box, Point } from '../../core/packs/types.ts';
import type { World } from '../../core/rules.ts';
import { playableLords } from '../../core/setup.ts';
import { boxOf, fit, grow, panBy, resize, wheelFactor, zoomAt, type Limits, type View } from '../../core/view.ts';
import { MiniMap } from '../../render/miniMap.ts';
import { Icon } from '../art.tsx';
import { TEXT } from '../words.ts';
import { namesOnMap, type Label } from './mapNames.ts';
import { provincesOf, seatOf, type Land } from './pickLand.ts';

const { found: LABEL } = TEXT;
/** Pixels a pointer moves before it is a drag and no click. */
const DRAG_START = 4;
const ZOOM_STEP = 1.43;
/** Free space around all provinces, as a share of their size. */
const EDGE = 0.06;
/** How much of what lies around is painted beneath the provinces, and with how many pixels at most. */
const GROUND = { around: 1.1, pixels: 2_500_000 };
/** Height of the names, in CSS pixels. */
const SIZES = { own: 21, seat: 17, lord: 14, free: 13 };

const pathOf = (rings: readonly Point[][]): string => rings.map((ring) => `M${ring.map((point) => point.join(' ')).join('L')}Z`).join('');
const cut = ([x0, y0, x1, y1]: Box, [left, top, right, bottom]: Box): Box => [Math.max(x0, left), Math.max(y0, top), Math.min(x1, right), Math.min(y1, bottom)];

interface ProvincesProps { world: World; land: Land; color: string; isOpen: boolean }
/** Every province in the colour of its owner. Nothing here depends on the camera. */
const Provinces = memo(function Provinces({ world, land, color, isOpen }: ProvincesProps) {
  const { campaign, map, outlines, style } = world.bundle;
  const paths = useMemo(() => new Map(map.provinces.map(({ id }) => [id, pathOf(outlines[id] ?? [])])), [map, outlines]);
  const own = new Set(provincesOf(world, land));
  const near = new Set(isOpen && land.replaces === null ? joinable(world, land.land) : []);
  const lords = new Map(campaign.factions.map((faction) => [faction.id, faction]));
  const kindOf = (id: string) => (own.has(id) ? 2 : Number(near.has(id)));
  // Later ones lie on top, so that their borders are whole.
  const inOrder = [...map.provinces].sort((a, b) => kindOf(a.id) - kindOf(b.id));
  return (
    <>
      {[...own].map((id) => <path key={`glow-${id}`} className="glow" d={paths.get(id)} />)}
      {inOrder.map(({ id, name, x, y }) => {
        const lord = lords.get(campaign.owners[id] ?? '');
        return (
          <path key={id} data-id={id} data-x={x} data-y={y} className={['', 'may', 'mine'][kindOf(id)]} d={paths.get(id)} fill={own.has(id) ? color : (lord?.color ?? style.unowned)}>
            <title>{lord ? LABEL.ownedLand(name, lord.name) : LABEL.freeLand(name)}</title>
          </path>
        );
      })}
    </>
  );
});

interface GroundProps { world: World; area: Box; view: View }
/** Sea and foreign land, painted once and then only moved. */
function Ground({ world: { bundle }, area, view }: GroundProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [x0, y0, x1, y1] = area;
  const scale = Math.sqrt(GROUND.pixels / Math.max(1, (x1 - x0) * (y1 - y0)));
  useEffect(() => {
    if (canvasRef.current) new MiniMap(canvasRef.current, bundle, area).draw(1, { owner: [], colors: [] });
  }, [area, bundle]);
  const transform = `translate(${(x0 - view.x) * view.k}px, ${(y0 - view.y) * view.k}px) scale(${view.k / scale})`;
  return <canvas ref={canvasRef} style={{ width: `${(x1 - x0) * scale}px`, height: `${(y1 - y0) * scale}px`, transform }} />;
}

interface Props {
  world: World;
  land: Land;
  color: string;
  /** The name of the new country. Without it the province of its capital is named. */
  name?: string;
  /** Limits what is seen. */
  box?: Box;
  /** Without it this is only a picture. */
  onPick?: (province: string) => void;
}

/** The provinces on the first day, with the land of the new country in its colour. */
export function LandMap({ world, land, color, name, box, onPick }: Props) {
  const { bundle } = world;
  const { campaign, map, outlines } = bundle;
  const stageRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View | null>(null);
  const dragRef = useRef<{ x: number; y: number; isMoving: boolean } | null>(null);
  /** A drag ends with a click on whatever lies under the pointer. */
  const wasDraggedRef = useRef(false);

  const { limits, whole, area } = useMemo(() => {
    const all = boxOf(map.provinces.flatMap(({ id, x, y }): Point[] => [[x, y], ...(outlines[id] ?? []).flat()])) ?? map.home;
    const bounds = grow(all, EDGE);
    const seen: Limits = { bounds, maxZoom: Math.max(map.zoom.near, 1e-3) };
    return { limits: seen, whole: bounds, area: cut(grow(all, GROUND.around), map.bounds) };
  }, [map, outlines]);

  // Read when the window changes: the camera does not begin anew then.
  const target = box ?? whole;
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const { clientWidth: w, clientHeight: h } = stage;
      if (w === 0 || h === 0) return;
      setView((now) => (now && !box ? resize(now, w, h, limits) : fit({ x: 0, y: 0, k: 1, w, h }, target, limits)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [box, limits, target]);

  const isPicture = onPick === undefined;
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || isPicture) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const { left, top } = stage.getBoundingClientRect();
      setView((now) => now && zoomAt(now, wheelFactor(event), event.clientX - left, event.clientY - top, limits));
    };
    // React listens to the wheel without the right to stop the page from scrolling.
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [isPicture, limits]);

  const onZoom = useCallback((factor: number) => setView((now) => now && zoomAt(now, factor, now.w / 2, now.h / 2, limits)), [limits]);
  const onPointerDown = useCallback((event: PointerEvent) => {
    wasDraggedRef.current = false;
    dragRef.current = event.button === 0 ? { x: event.clientX, y: event.clientY, isMoving: false } : null;
  }, []);
  const onPointerMove = useCallback((event: PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const [dx, dy] = [event.clientX - drag.x, event.clientY - drag.y];
    if (!drag.isMoving && Math.hypot(dx, dy) <= DRAG_START) return;
    // Only now: a captured pointer would click the whole map and not the province under it.
    if (!drag.isMoving) event.currentTarget.setPointerCapture(event.pointerId);
    wasDraggedRef.current = true;
    dragRef.current = { x: event.clientX, y: event.clientY, isMoving: true };
    setView((now) => now && panBy(now, dx, dy, limits));
  }, [limits]);
  const onPointerEnd = useCallback(() => {
    dragRef.current = null;
  }, []);
  const onClick = useCallback((event: MouseEvent) => {
    if (wasDraggedRef.current) return;
    const id = event.target instanceof Element ? event.target.closest('[data-id]')?.getAttribute('data-id') : null;
    if (id) onPick?.(id);
  }, [onPick]);

  const labels = useMemo((): Label[] => {
    const own = new Set(provincesOf(world, land));
    const seat = map.provinces.find(({ id }) => id === seatOf(world, land));
    const lords = playableLords(world).flatMap(({ id, name: lord, capital }) => {
      const at = map.provinces[capital];
      return at && id !== land.replaces ? [{ text: lord, x: at.x, y: at.y, size: SIZES.lord, isSeat: true }] : [];
    });
    const isNamed = (id: string) => (own.has(id) ? name === undefined : campaign.owners[id] === undefined);
    return [
      ...(seat ? [{ text: name ?? seat.name, x: seat.x, y: seat.y, size: name === undefined ? SIZES.seat : SIZES.own, isSeat: true }] : []),
      ...lords,
      ...map.provinces.flatMap(({ id, name: text, x, y }) => (id !== seat?.id && isNamed(id) ? [{ text, x, y, size: SIZES.free, isSeat: false }] : [])),
    ];
  }, [campaign, land, map, name, world]);

  const handlers = isPicture ? {} : { onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd, onClick };
  return (
    <div className={`land-stage ${isPicture ? 'still' : ''}`} ref={stageRef} style={{ background: bundle.style.sea }} {...handlers}>
      {view && <Ground world={world} area={area} view={view} />}
      {view && (
        <svg className="land-map" viewBox={`${view.x} ${view.y} ${view.w / view.k} ${view.h / view.k}`} role="group" aria-label={LABEL.map}>
          <Provinces world={world} land={land} color={color} isOpen={!isPicture} />
          {namesOnMap(labels, 1 / view.k).map(({ text, x, y, size, seat }) => (
            <g key={`${text}-${x}-${y}`}>
              {seat && <circle className="seat" cx={seat[0]} cy={seat[1]} r={3 / view.k} />}
              <text className={seat ? '' : 'small'} x={x} y={y} fontSize={size}>{text}</text>
            </g>
          ))}
        </svg>
      )}
      {!isPicture && (
        <div className="zoom">
          <button type="button" aria-label={TEXT.map.zoomIn} onClick={() => onZoom(ZOOM_STEP)}><Icon name="plus" /></button>
          <button type="button" aria-label={TEXT.map.zoomOut} onClick={() => onZoom(1 / ZOOM_STEP)}><Icon name="minus" /></button>
        </div>
      )}
    </div>
  );
}
