import type { Point } from '../../core/packs/types.ts';
import type { Context } from './pen.ts';

const TONES = ['#c6c99c', '#b8bd8b', '#a9b07b', '#9ba26d'] as const;
const LINE = { color: '#7d7a55', width: 0.9, share: 0.55 };

/** Corners are rounded, so few points are enough at any zoom. */
export const hillPaths = (levels: readonly (readonly (readonly Point[])[])[]): Path2D[] => levels.map((loops) => {
  const path = new Path2D();
  for (const loop of loops) {
    const at = (i: number): Point => loop[i % loop.length] ?? [0, 0];
    const middle = (i: number): Point => [(at(i)[0] + at(i + 1)[0]) / 2, (at(i)[1] + at(i + 1)[1]) / 2];
    path.moveTo(...middle(0));
    for (let i = 1; i <= loop.length; i++) path.quadraticCurveTo(...at(i), ...middle(i));
    path.closePath();
  }
  return path;
});

/** Mountains as a few flat steps, in units of the map at `k` pixels each. */
export function drawHills(c: Context, paths: readonly Path2D[], k: number, alpha: number): void {
  c.save();
  c.strokeStyle = LINE.color;
  c.lineWidth = LINE.width / k;
  paths.forEach((path, i) => {
    c.globalAlpha = alpha;
    c.fillStyle = TONES[i] ?? TONES[3];
    c.fill(path, 'evenodd');
    c.globalAlpha = alpha * LINE.share;
    c.stroke(path);
  });
  c.restore();
}
