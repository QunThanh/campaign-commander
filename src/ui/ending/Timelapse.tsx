import { useEffect, useMemo, useRef, useState } from 'react';
import { paceOf, type Frame } from '../../core/chronicle.ts';
import type { Game } from '../../core/game.ts';
import type { Box } from '../../core/packs/types.ts';
import { boxOf, grow, shaped } from '../../core/view.ts';
import { MiniMap } from '../../render/miniMap.ts';
import { monthWords, TEXT, wonWords } from '../words.ts';

/** The whole of it, with the pause on the last month. */
const LIMIT = 12_000;
const LAST_PAUSE = 1400;
/** Months with a gain that can be read at the same time. */
const LINES = 3;
/** Names on the map at once; more of them would lie on top of each other. */
const NAMES = 3;

/** Height of the names on the map, in CSS pixels. */
const NAME_SIZE = 17;
/** Free space around the land, as a share of its size. */
const EDGE = 0.08;

/** How far to move a stretch so that it does not reach beyond the map, as long as it fits. */
const inside = (from: number, to: number, first: number, last: number): number => (to - from > last - first ? 0 : Math.max(first - from, 0) + Math.min(last - to, 0));
function within([x0, y0, x1, y1]: Box, [left, top, right, bottom]: Box): Box {
  const [dx, dy] = [inside(x0, x1, left, right), inside(y0, y1, top, bottom)];
  return [x0 + dx, y0 + dy, x1 + dx, y1 + dy];
}

/** How the land was won, month by month. */
export function Timelapse({ game, frames, onEnd }: { game: Game; frames: readonly Frame[]; onEnd: () => void }) {
  const { bundle, state } = game;
  const { map, campaign, outlines, style } = bundle;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<MiniMap | null>(null);
  const [now, setNow] = useState(0);
  const [size, setSize] = useState(() => ({ w: innerWidth, h: innerHeight }));
  /** Everything the player ever held, so that nothing is won out of sight. */
  const land = useMemo(() => {
    const held = map.provinces.filter((_, i) => frames.some(({ owner }) => owner[i] === state.player + 1));
    const box = boxOf(held.flatMap(({ id }) => (outlines[id] ?? []).flat()));
    return box ? grow(box, EDGE) : map.home;
  }, [frames, map, outlines, state]);
  const area = useMemo(() => within(shaped(land, size.w / size.h), map.bounds), [land, map, size]);
  /** All who broke away look the same: there is no time to tell them apart. */
  const colors = useMemo(() => {
    const rebels = campaign.rebels?.colors[0];
    return state.factions.map(({ color, isRebel }) => (isRebel ? (rebels ?? color) : color));
  }, [campaign, state]);

  useEffect(() => {
    const onResize = () => {
      if (innerWidth > 0 && innerHeight > 0) setSize({ w: innerWidth, h: innerHeight });
    };
    addEventListener('resize', onResize);
    return () => removeEventListener('resize', onResize);
  }, []);
  // The clock decides what is shown, so a slow computer leaves months out instead of taking longer.
  useEffect(() => {
    let sum = 0;
    const ends = paceOf(frames, LIMIT - LAST_PAUSE).map((one) => (sum += one));
    const start = performance.now();
    let request = 0;
    const tick = () => {
      const past = performance.now() - start;
      if (past >= sum + LAST_PAUSE) return onEnd();
      const next = ends.findIndex((one) => one > past);
      setNow(next < 0 ? frames.length - 1 : next);
      request = requestAnimationFrame(tick);
    };
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [frames, onEnd]);
  useEffect(() => {
    miniRef.current = canvasRef.current && new MiniMap(canvasRef.current, bundle, area);
  }, [area, bundle]);
  const frame = frames[now];
  useEffect(() => {
    if (frame) miniRef.current?.draw(devicePixelRatio, { owner: frame.owner, colors });
  }, [area, colors, frame]);

  if (!frame) return null;
  const own = state.player + 1;
  const pathOf = (province: number) => (outlines[map.provinces[province]?.id ?? ''] ?? []).map((ring) => `M${ring.map((point) => point.join(' ')).join('L')}Z`).join('');
  const lines = frames.slice(0, now + 1).filter(({ gained }) => gained.length > 0).slice(-LINES);
  const [x0, y0, x1, y1] = area;
  return (
    <div className="lapse" style={{ background: style.sea }}>
      <canvas ref={canvasRef} />
      <svg viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} fontSize={(NAME_SIZE * (x1 - x0)) / size.w} aria-hidden="true">
        {frame.gained.map((province) => <path key={province} d={pathOf(province)} />)}
        {frame.gained.slice(0, NAMES).map((province) => {
          const at = map.provinces[province];
          return at && <text key={province} x={at.x} y={at.y}>{at.name}</text>;
        })}
      </svg>
      <div className="when">
        <strong>{monthWords(campaign.calendar, frame.turn)}</strong>
        <span>{TEXT.ending.held(frame.owner.filter((owner) => owner === own).length, map.provinces.length)}</span>
      </div>
      <ul className="gains">
        {lines.map(({ turn, gained }) => <li key={turn}><b>{monthWords(campaign.calendar, turn)}</b>{wonWords(gained.map((province) => map.provinces[province]?.name ?? ''))}</li>)}
      </ul>
      <div className="run"><i style={{ width: `${((now + 1) / frames.length) * 100}%` }} /></div>
    </div>
  );
}
