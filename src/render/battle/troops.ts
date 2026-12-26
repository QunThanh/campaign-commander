import type { Point } from '../../core/packs/types.ts';
import { banner, clouds, earth, embers, flame, puff, sparks, tracer } from './effects.ts';
import { SIDES, type BattlePictures, type PictureId } from './pictures.ts';
import { BATTLE, chance, part, slowly } from './timing.ts';

type Context = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
const MEN = 8;

export interface Army {
  color: string;
  rides: boolean;
  /** Share of the men who fall. */
  falls: number;
  side: -1 | 1;
  flees: boolean;
}
export interface Battle { left: Army; right: Army; hasGuns: boolean; /** Nobody stands on water. */ atSea: boolean }

/** Frames of the sheets: a run of eight, then what comes after it. */
const RUN = 8;
const JAB = { rest: 8, half: 9, full: 10 };
const RIFLE = { stands: 8, shoots: 9, kneels: 10, kneelsAndShoots: 11 };
const TANK = { stands: 8, shoots: [9, 10, 11] };

interface Pose { frame: number; x: number; y: number; facing: 1 | -1; alpha: number; /** Radians he has fallen backwards. */ turn?: number }
/** One frame of a sheet with its feet at (x, y). */
export function sprite(context: Context, pictures: BattlePictures, id: PictureId, cloth: string, { frame, x, y, facing, alpha, turn = 0 }: Pose, foot = 0.8): void {
  const sheet = alpha > 0 ? pictures.get(id, cloth) : null;
  if (!sheet) return;
  const { image, cell, frames } = sheet;
  const side = SIDES[id];
  context.save();
  context.translate(x, y);
  context.scale(facing, 1);
  if (turn !== 0) context.rotate(turn);
  context.globalAlpha = alpha;
  context.drawImage(image, (frame % frames) * cell, 0, cell, cell, -side / 2, -side * foot, side, side);
  context.restore();
}

const runFrame = (step: number): number => Math.floor((((step % TAU) + TAU) % TAU) / TAU * RUN) % RUN;
const facingOf = (side: -1 | 1, isFleeing: boolean): 1 | -1 => ((side < 0) === isFleeing ? -1 : 1);
/** When a man lies on the ground, 0 to 1. */
const fallenAt = (t: number, seed: number): number => slowly(part(t, 560 + chance(seed + 8) * 620, 760 + chance(seed + 8) * 620));

interface Man { army: Army; seed: number; i: number; y: number; isTank?: boolean }
const seedOf = (i: number, side: number): number => i + (side > 0 ? 50 : 0);

function spearmen(context: Context, pictures: BattlePictures, [x, y]: Point, t: number, armies: readonly Army[]): void {
  const men = armies.flatMap((army) => Array.from({ length: army.rides ? MEN - 2 : MEN }, (_, i): Man => {
    const seed = seedOf(i, army.side);
    return { army, seed, i, y: y - 11 + (i % 3) * 13 + chance(seed + 5) * 3 };
  })).sort((a, b) => a.y - b.y);
  for (const { army, seed, i, y: at } of men) {
    const { side, flees, rides, color } = army;
    const run = slowly(part(t, 60 + chance(seed) * 150, BATTLE.shock + chance(seed + 1) * 160));
    const start = 84 + chance(seed + 2) * 16;
    const line = 7 + Math.floor(i / 3) * (rides ? 24 : 19) + (i % 3) * 5 + chance(seed + 3) * 4;
    const isFighting = t > BATTLE.shock && t < BATTLE.turns;
    const end = slowly(part(t, BATTLE.turns, BATTLE.over));
    const px = side * (start + (line - start) * run) + (isFighting ? Math.sin(t / 55 + seed * 2) * 3 : 0) + side * end * (flees ? 60 : -14);
    const falls = chance(seed + 11) < army.falls;
    const fallen = falls ? fallenAt(t, seed) : 0;
    const leaves = flees ? 1 - part(t, BATTLE.turns + 250, BATTLE.over) : 1 - part(t, BATTLE.over + 150, BATTLE.over + 500);
    const alpha = Math.min(part(t, 40, 160), leaves, 1 - part(fallen, 0.85, 1) * part(t, BATTLE.turns, BATTLE.over));
    const jab = Math.sin(t / 50 + seed * 1.7);
    const jabbing = jab > 0.35 ? JAB.half : JAB.rest;
    const fights = jab > 0.8 ? JAB.full : jabbing;
    const standing = isFighting ? fights : runFrame(t / 38 + seed);
    sprite(context, pictures, rides ? 'mounted' : 'foot', color, {
      frame: fallen > 0 ? JAB.rest : standing, x: x + px, y: at - (isFighting && !falls ? Math.abs(Math.sin(t / 70 + seed)) * 1.6 : 0),
      facing: facingOf(side, flees && t > BATTLE.turns && !falls), alpha, turn: -fallen * 1.45,
    });
  }
}

const ARROWS = 11;
/** Both sides shoot before they meet; every third arrow burns. */
function volley(context: Context, pictures: BattlePictures, [x, y]: Point, t: number, armies: readonly Army[]): void {
  for (const { side, color } of armies) for (let i = 0; i < ARROWS; i++) {
    const seed = i * 7 + (side > 0 ? 100 : 0);
    const p = (t - chance(seed) * 260) / 360;
    if (p < 0 || p > 1) continue;
    const from: Point = [x + side * (62 + chance(seed + 1) * 26), y - 4 + chance(seed + 2) * 12];
    const to: Point = [x - side * (12 + chance(seed + 3) * 46), y + 4 + chance(seed + 4) * 16];
    const high = 44 + chance(seed + 5) * 20;
    const at = (q: number): Point => [from[0] + (to[0] - from[0]) * q, from[1] + (to[1] - from[1]) * q - 4 * high * q * (1 - q)];
    const [head, tail] = [at(p), at(Math.max(0, p - 0.085))];
    const [dx, dy] = [head[0] - tail[0], head[1] - tail[1]];
    sprite(context, pictures, 'arrow', color, { frame: 0, x: (head[0] + tail[0]) / 2, y: (head[1] + tail[1]) / 2, facing: 1, alpha: Math.min(1, (1 - p) * 6), turn: Math.atan2(dy, dx) }, 0.5);
    if (i % 3 !== 0) continue;
    for (let k = 1; k < 5; k++) puff(context, ...at(Math.max(0, p - k * 0.045)), 3 - k * 0.45, k < 3 ? '#ffb63d' : '#d8521f', 0.75 - k * 0.13);
    puff(context, ...head, 2.6, '#ffe08a', 1);
  }
}

/** How far the last shot of a rifle is over, 0 to 1, or null between two shots. */
const shotAt = (t: number, seed: number): number | null => {
  const since = (t + chance(seed + 400) * 300) % (230 + chance(seed + 410) * 160);
  return since < 150 ? since / 150 : null;
};
const TANK_SHOTS = [430, 760, 1090];

/** They keep their distance and shoot; only the winner goes forward in the end. */
function riflemen(context: Context, pictures: BattlePictures, [x, y]: Point, t: number, armies: readonly Army[], atSea: boolean): void {
  const men = armies.flatMap((army): Man[] => [
    ...(army.rides ? [0, 1].map((i) => ({ army, i, seed: seedOf(80 + i, army.side), y: y - 14 + i * 24, isTank: true })) : []),
    ...Array.from({ length: army.rides ? 4 : MEN }, (_, i) => ({ army, i, seed: seedOf(i, army.side), y: (army.rides ? y - 9 + (i % 2) * 24 : y - 13 + (i % 3) * 14) + chance(i + 5) * 3 })),
  ]).sort((a, b) => a.y - b.y);
  for (const { army, i, seed, y: at, isTank } of men) {
    const { side, flees, rides, color } = army;
    const start = 88 + chance(seed + 2) * 16;
    const behindTanks = 62 + Math.floor(i / 2) * 15 + (i % 2) * 6;
    const onFoot = rides ? behindTanks : 27 + Math.floor(i / 3) * 17 + (i % 3) * 5 + chance(seed + 3) * 4;
    const line = isTank ? 36 + i * 9 : onFoot;
    const run = slowly(part(t, 40 + chance(seed) * 120, 380 + chance(seed + 1) * 160));
    const end = slowly(part(t, BATTLE.turns, BATTLE.over));
    const px = side * (start + (line - start) * run + end * (flees ? 62 : -line * 0.75));
    const isFleeing = flees && t > BATTLE.turns;
    const isMoving = run < 1 || t > BATTLE.turns;
    if (isTank) {
      const shot = TANK_SHOTS.map((when) => (t - when - i * 130) / 180).find((p) => p >= 0 && p < 1) ?? null;
      const recoil = TANK.shoots[Math.floor((shot ?? 0) * TANK.shoots.length)] ?? TANK.stands;
      const drives = isMoving ? runFrame(t / 38) : TANK.stands;
      if (!atSea) sprite(context, pictures, 'mounted', color, { frame: shot === null ? drives : recoil, x: x + px, y: at + 6, facing: facingOf(side, isFleeing), alpha: Math.min(part(t, 0, 140), 1 - part(t, BATTLE.over + 150, BATTLE.over + 500)) });
      if (shot !== null) tracer(context, [x + px - side * 34, at - 12], [x - side * 40, at - 2], shot);
      continue;
    }
    const fallen = chance(seed + 11) < army.falls ? fallenAt(t, seed) : 0;
    const alpha = Math.min(part(t, 40, 160), flees ? 1 - part(t, BATTLE.turns + 250, BATTLE.over) : 1 - part(t, BATTLE.over + 150, BATTLE.over + 500));
    if (alpha <= 0) continue;
    const isFighting = t > BATTLE.shock - 90 && t < BATTLE.turns + (flees ? 0 : 250);
    const shot = isFighting && fallen === 0 ? shotAt(t, seed) : null;
    const kneels = !isMoving && i % 3 !== 0;
    const isShooting = shot !== null && shot < 0.32;
    const [still, shoots] = kneels ? [RIFLE.kneels, RIFLE.kneelsAndShoots] : [RIFLE.stands, RIFLE.shoots];
    const moves = isMoving && fallen === 0 ? runFrame(t / 38 + seed) : still;
    if (!atSea) sprite(context, pictures, 'foot', color, { frame: isShooting ? shoots : moves, x: x + px, y: at, facing: facingOf(side, isFleeing && fallen === 0), alpha, turn: -fallen * 1.45 });
    if (shot === null) continue;
    tracer(context, [x + px - side * 17, at - 9 + (kneels ? 3 : 0)], [x - side * (20 + chance(seed + Math.floor(t / 300)) * 50), y - 14 + chance(seed + 7) * 30], shot);
  }
}

/** Everything of a fight that stands before the cards. `middle` is the ground between both armies. */
export function battle(context: Context, pictures: BattlePictures, middle: Point, t: number, { left, right, hasGuns, atSea }: Battle): void {
  if (t < 0 || t > BATTLE.smoke) return;
  const [x, y] = middle;
  const armies = [left, right];
  clouds(context, middle, t, false);
  // The dead and those who carry the flag leave a little later than the fight is over.
  const hasMen = t < BATTLE.over + 500;
  if (hasMen && hasGuns) riflemen(context, pictures, middle, t, armies, atSea);
  if (hasMen && !hasGuns && !atSea) spearmen(context, pictures, middle, t, armies);
  if (hasGuns && !atSea) earth(context, middle, t);
  if (!hasGuns) volley(context, pictures, middle, t, armies);
  sparks(context, middle, t);
  const burning = Math.min(part(t, 560, 800), 1 - part(t, BATTLE.over + 700, BATTLE.smoke - 500));
  for (const [dx, dy, h] of [[-56, 18, 14], [52, 20, 17], [30, 28, 10]] as const) flame(context, x + dx, y + dy, h, t, burning);
  clouds(context, middle, t, true);
  embers(context, middle, t);
  if (!atSea) banner(context, x, y + 6, t, (left.flees ? right : left).color);
}
