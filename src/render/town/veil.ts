import { layered, smooth } from './land.ts';
import { around, faint, trace, type Context } from './pen.ts';
import { GATES } from './plan.ts';

type Paint = (x: number, y: number) => [red: number, green: number, blue: number, alpha: number];

const once = <T,>(make: () => T): (() => T) => {
  let made: T | null = null;
  return () => (made ??= make());
};

/** A square picture that is worked out point by point, once. */
const sheetOf = (size: number, paint: Paint) => once((): HTMLCanvasElement => {
  const sheet = document.createElement('canvas');
  sheet.width = sheet.height = size;
  const context = sheet.getContext('2d');
  if (!context) return sheet;
  const picture = context.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) picture.data.set(paint(x, y), (y * size + x) * 4);
  context.putImageData(picture, 0, 0);
  return sheet;
});

const PAPER_SIZE = 256;
const paper = sheetOf(PAPER_SIZE, (x, y) => {
  const tone = (layered((x / PAPER_SIZE) * 8, (y / PAPER_SIZE) * 8, 4, 8) - 0.5) * 46;
  return [214 + tone, 200 + tone, 166 + tone, 255];
});

const SOFT_SIZE = 192;
const SOFT = 172; // how far the patch reaches, in lengths of the town
/** A patch without a border: it thins out unevenly into the land around. */
const softSheet = (paint: (x: number, y: number) => [number, number, number]) => sheetOf(SOFT_SIZE, (x, y) => {
  const away = Math.hypot((x / SOFT_SIZE - 0.5) * 2, (y / SOFT_SIZE - 0.5) * 2);
  // Long tongues reach out, finer ones fray them.
  const fray = (layered(x / 26, y / 26, 4) - 0.5) * 0.62;
  return [...paint(x, y), smooth(0.9, 0.56, away + fray) * smooth(1, 0.86, away) * 255];
});
const softPaper = softSheet((x, y) => {
  const tone = (layered(x / 17, y / 17, 4) - 0.5) * 44;
  return [222 + tone, 210 + tone, 180 + tone];
});
const softGround = softSheet(() => [221, 208, 174]);

/** Works the sheets out ahead of time, which takes longer than a frame has. */
export const warmUp = (): void => { paper(); softPaper(); softGround(); };

/** The ground of a town without a wall. */
export const drawSoftGround = (c: Context): void => c.drawImage(softGround(), -SOFT, -SOFT, SOFT * 2, SOFT * 2);

/** A part of the map nobody has drawn yet: blank paper over a town that the player may not look into, with the roads from its gates. */
export function drawVeil(c: Context, bends: readonly number[], hasWall: boolean): void {
  if (!hasWall) return c.drawImage(softPaper(), -SOFT, -SOFT, SOFT * 2, SOFT * 2);
  c.save();
  trace(c, around(98.4, bends));
  c.clip();
  const size = 230;
  for (const x of [-size, 0]) for (const y of [-size, 0]) c.drawImage(paper(), x, y, size + 0.3, size + 0.3);
  faint(c, 0.6, () => {
    c.strokeStyle = '#7d6c4e';
    c.lineWidth = 0.9;
    c.setLineDash([4, 3.4]);
    c.beginPath();
    for (const angle of GATES) { c.moveTo(Math.cos(angle) * 95, Math.sin(angle) * 95); c.lineTo(Math.cos(angle) * 40, Math.sin(angle) * 40); }
    c.stroke();
  });
  // Darker towards the wall.
  faint(c, 0.5, () => {
    const fade = c.createRadialGradient(0, 0, 60, 0, 0, 110);
    fade.addColorStop(0, '#a08c6400');
    fade.addColorStop(1, '#a08c64');
    c.fillStyle = fade;
    c.fillRect(-125, -125, 250, 250);
  });
  c.restore();
}
