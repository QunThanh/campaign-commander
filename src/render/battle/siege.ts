import type { Point } from '../../core/packs/types.ts';
import { clouds, collapse, flame, puff, shine, trail } from './effects.ts';
import type { BattlePictures } from './pictures.ts';
import { sprite } from './troops.ts';
import { chance, FALL, HITS, part, SIEGE } from './timing.ts';

type Context = CanvasRenderingContext2D;

export interface Assault {
  /** The middle of the foot of the wall. */
  foot: Point;
  /** Where the engines stand; empty when they are out of sight. */
  engines: readonly Point[];
  /** 1 when they shoot to the right. */
  dir: 1 | -1;
  attacker: string;
  defender: string;
  breaks: boolean;
  hasGuns: boolean;
}

const RUIN = { frames: 12, long: 800 };
/** What an engine does from `from` ms before to `to` ms after a shot, in frames 1 to 7; 0 is waiting. */
const SHOT = { from: 70, to: 330, frames: 7 };
/** How far the men and stones of engines out of sight come from. */
const OUT_OF_SIGHT = { far: 250, high: 70 };
/** The tip of the arm, or the mouth of the barrel. */
const MOUTH = { melee: [4, -43], guns: [21, -31] } as const;

function wall(context: Context, pictures: BattlePictures, { foot: [x, y], dir, defender, breaks }: Assault, t: number): void {
  const alpha = Math.min(part(t, 0, 180), 1 - part(t, SIEGE.over + 250, SIEGE.over + 800));
  const shake = HITS.reduce((sum, hit) => (t > hit ? sum + Math.sin((t - hit) / 11) * Math.exp(-(t - hit) / 80) * 2.6 : sum), 0);
  const about = { x: x + shake, y, facing: dir, alpha };
  const fallen = Math.min(RUIN.frames - 1, Math.floor(((t - FALL) / RUIN.long) * RUIN.frames));
  if (breaks && t > FALL && pictures.get('ruin', defender)) return sprite(context, pictures, 'ruin', defender, { ...about, frame: fallen });
  sprite(context, pictures, 'wall', defender, { ...about, frame: HITS.filter((hit) => t > hit).length });
}

const shotsOf = (engine: number, count: number): number[] => SIEGE.shots.filter((_, i) => i % count === engine);

function engine(context: Context, pictures: BattlePictures, [x, y]: Point, t: number, shots: readonly number[], { dir, attacker, hasGuns }: Assault): void {
  const alpha = Math.min(part(t, 0, 60), 1 - part(t, SIEGE.over + 100, SIEGE.over + 500));
  const last = shots.findLast((shot) => t >= shot - SHOT.from);
  const since = last === undefined ? null : t - last;
  const frame = since === null ? 0 : Math.min(SHOT.frames, 1 + Math.floor(((since + SHOT.from) / (SHOT.from + SHOT.to)) * SHOT.frames));
  sprite(context, pictures, 'engine', attacker, { frame, x, y, facing: dir, alpha });
  if (!hasGuns || since === null || since < 0 || since > 600) return;
  for (let i = 0; i < 5; i++) puff(context, x + dir * (22 + i * 5 + since * 0.018), y - 33 - i * 3 - since * 0.02, 4 + i + since * 0.012, '#cfc9bd', 0.6 * (1 - since / 600));
}

/** Behind the cards: the wall. */
export function siegeBehind(context: Context, pictures: BattlePictures, assault: Assault, t: number): void {
  if (t > SIEGE.over + 800) return;
  wall(context, pictures, assault, t);
}
export function drawEngines(context: Context, pictures: BattlePictures, assault: Assault, t: number): void {
  assault.engines.forEach((at, i) => engine(context, pictures, at, t, shotsOf(i, assault.engines.length), assault));
}

/** Stones in the air, every second one on fire, and what they do where they hit. */
function shots(context: Context, pictures: BattlePictures, { foot, engines, dir, attacker, hasGuns }: Assault, t: number): void {
  SIEGE.shots.forEach((shot, i) => {
    const p = (t - shot) / SIEGE.flight;
    if (p < 0) return;
    const engine = engines[i % Math.max(1, engines.length)];
    const [mx, my] = hasGuns ? MOUTH.guns : MOUTH.melee;
    const [sx, sy]: Point = engine ? [engine[0] + dir * mx, engine[1] + my] : [foot[0] - dir * OUT_OF_SIGHT.far, foot[1] - OUT_OF_SIGHT.high];
    const [ex, ey]: Point = [foot[0] - dir * 10 + (i - 1.5) * 9, foot[1] - 18 - (i % 2) * 6];
    if (p > 1) return shine(context, [ex, ey], (t - shot - SIEGE.flight) / 300, hasGuns ? 27 : 19, i * 20);
    const high = (hasGuns ? 22 : 46) + Math.hypot(ex - sx, ey - sy) * 0.22;
    const at = (q: number): Point => [sx + (ex - sx) * q, sy + (ey - sy) * q - 4 * high * q * (1 - q)];
    trail(context, at, p, { count: 7, gap: 0.035, size: 4.6, isBurning: hasGuns || i % 2 === 1 });
    const [x, y] = at(p);
    sprite(context, pictures, 'shot', attacker, { frame: 0, x, y, facing: 1, alpha: 1, turn: p * 9 + chance(i) }, 0.5);
  });
}

/** Before the soldiers: stones, fire and dust. */
export function siegeBefore(context: Context, pictures: BattlePictures, assault: Assault, t: number): void {
  const { foot: [x, y], breaks } = assault;
  const burning = Math.min(part(t, HITS[1] ?? 0, (HITS[1] ?? 0) + 200), 1 - part(t, SIEGE.over + 500, SIEGE.smoke - 500));
  for (const [dx, dy, h] of breaks ? [[-22, 2, 15], [18, 1, 19], [40, -30, 12]] as const : [[-14, -30, 12], [20, -31, 10]] as const) flame(context, x + dx, y + dy, h, t, burning);
  if (breaks) collapse(context, [x, y], t);
  clouds(context, [x, y - 8], t - 250, true);
  shots(context, pictures, assault, t);
}
