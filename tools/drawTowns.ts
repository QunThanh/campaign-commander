// Turns the drawings of the close view, which the draft paints on a canvas, into SVG files of the symbols pack. Usage: npm run draw:towns [-- folder]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');
const DRAFT = path.join(ROOT, 'docs/mockups/bon-muc-zoom');
const OUT = path.resolve(process.argv[2] ?? path.join(ROOT, 'packs/symbols/ban-do-tac-chien/town'));

const SIZE = 64;
/** Pictures that need another room than the lots in the town. */
const SIZES: Record<string, number> = { cang: 160, bay: 160 };
const GRANARY_SIZE = 40;
const HOUSE_SIZE = 18;
const TREE_SIZE = 12;
const OLD_COLORS = 4;
const MODERN_COLORS = 6;
/** Walls and moats follow the shape of each town, so the code draws them. */
const BY_CODE: readonly string[] = ['tuong', 'hao'];

type Matrix = [number, number, number, number, number, number];
interface Pen { matrix: Matrix; fillStyle: string; strokeStyle: string; lineWidth: number; lineCap: string; lineJoin: string; globalAlpha: number; dash: number[] }
type Draw = (c: unknown) => void;

const round = (value: number): number => {
  if (!Number.isFinite(value)) throw new Error('A drawing uses a number that is not finite');
  return Number(value.toFixed(2)) || 0;
};

/** Takes the orders of a canvas and keeps them as SVG. Whatever it does not know throws, so that nothing gets lost in silence. */
class Recorder {
  readonly items: string[] = [];
  private path = '';
  private pen: Pen = { matrix: [1, 0, 0, 1, 0, 0], fillStyle: '#000000', strokeStyle: '#000000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', globalAlpha: 1, dash: [] };
  private readonly saved: Pen[] = [];

  set(key: keyof Pen, value: unknown): void { Object.assign(this.pen, { [key]: value }); }
  get(key: keyof Pen): unknown { return this.pen[key]; }

  save(): void { this.saved.push({ ...this.pen }); }
  restore(): void { this.pen = this.saved.pop() ?? this.pen; }
  translate(x: number, y: number): void { this.multiply([1, 0, 0, 1, x, y]); }
  scale(x: number, y: number): void { this.multiply([x, 0, 0, y, 0, 0]); }
  rotate(angle: number): void { this.multiply([Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0]); }
  setLineDash(dash: number[]): void { this.pen.dash = [...dash]; }

  beginPath(): void { this.path = ''; }
  closePath(): void { this.path += 'Z'; }
  moveTo(x: number, y: number): void { this.path += `M${this.at(x, y)}`; }
  lineTo(x: number, y: number): void { this.path += `${this.path ? 'L' : 'M'}${this.at(x, y)}`; }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void { this.path += `Q${this.at(cx, cy)} ${this.at(x, y)}`; }
  rect(x: number, y: number, w: number, h: number): void { this.path += `M${[[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([px, py]) => this.at(px ?? 0, py ?? 0)).join('L')}Z`; }
  arc(x: number, y: number, r: number, from: number, to: number, ...more: unknown[]): void { this.ellipse(x, y, r, r, 0, from, to, ...more); }
  ellipse(x: number, y: number, rx: number, ry: number, turn: number, from: number, to: number, ...more: unknown[]): void {
    if (more.length > 0) throw new Error('Arcs that run backwards are not supported');
    const scale = this.evenScale();
    const [a, b] = this.pen.matrix;
    const point = (angle: number) => {
      const [u, v] = [Math.cos(angle) * rx, Math.sin(angle) * ry];
      return this.at(x + u * Math.cos(turn) - v * Math.sin(turn), y + u * Math.sin(turn) + v * Math.cos(turn));
    };
    const tilt = round(((turn + Math.atan2(b, a)) * 180) / Math.PI);
    // In two halves, as an SVG arc cannot end where it began.
    // A canvas goes on clockwise when the end lies before the beginning.
    const until = to < from ? to + Math.PI * 2 * Math.ceil((from - to) / (Math.PI * 2)) : to;
    const half = (until - from) / 2;
    this.path += `${this.path ? 'L' : 'M'}${point(from)}`;
    for (const end of [from + half, until]) this.path += `A${round(rx * scale)} ${round(ry * scale)} ${tilt} 0 1 ${point(end)}`;
  }

  fill(rule?: unknown): void {
    if (rule !== undefined) throw new Error('fill() with arguments is not supported');
    this.add(`fill="${this.color(this.pen.fillStyle)}"`);
  }
  stroke(path?: unknown): void {
    if (path !== undefined) throw new Error('stroke() with arguments is not supported');
    const { strokeStyle, lineWidth, lineCap, lineJoin, dash } = this.pen;
    const scale = this.evenScale();
    const extras = [
      lineCap === 'butt' ? '' : ` stroke-linecap="${lineCap}"`,
      lineJoin === 'miter' ? '' : ` stroke-linejoin="${lineJoin}"`,
      dash.length === 0 ? '' : ` stroke-dasharray="${dash.map((one) => round(one * scale)).join(' ')}"`,
    ];
    this.add(`fill="none" stroke="${this.color(strokeStyle)}" stroke-width="${round(lineWidth * scale)}"${extras.join('')}`);
  }
  drawImage(sheet: Sheet, x: number, y: number, w: number, h: number): void {
    const [a, b, c, d, e, f] = this.combined([w / sheet.width, 0, 0, h / sheet.height, x, y]);
    const matrix = [a, b, c, d].map((one) => Number(one.toFixed(5))).concat(round(e), round(f));
    this.items.push(`<g transform="matrix(${matrix.join(' ')})"${this.opacity()}>${sheet.recorder.items.join('')}</g>`);
  }

  private add(paint: string): void {
    if (this.path) this.items.push(`<path d="${this.path}" ${paint}${this.opacity()}/>`);
  }
  private opacity(): string { return this.pen.globalAlpha === 1 ? '' : ` opacity="${round(this.pen.globalAlpha)}"`; }
  private color(paint: unknown): string {
    if (typeof paint !== 'string' || !/^#[0-9a-f]{3,8}$/i.test(paint)) throw new Error(`Colour ${String(paint)} is not supported`);
    return paint;
  }
  private at(x: number, y: number): string {
    const [a, b, c, d, e, f] = this.pen.matrix;
    return `${round(a * x + c * y + e)} ${round(b * x + d * y + f)}`;
  }
  private combined([a, b, c, d, e, f]: Matrix): Matrix {
    const [A, B, C, D, E, F] = this.pen.matrix;
    return [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F];
  }
  private multiply(by: Matrix): void { this.pen.matrix = this.combined(by); }
  /** Lines and circles can only be written down where both directions are scaled alike. */
  private evenScale(): number {
    const [a, b, c, d] = this.pen.matrix;
    const [along, across] = [Math.hypot(a, b), Math.hypot(c, d)];
    if (Math.abs(along - across) > 1e-6) throw new Error('An uneven scale is not supported');
    return along;
  }
}

const PEN_KEYS: readonly string[] = ['fillStyle', 'strokeStyle', 'lineWidth', 'lineCap', 'lineJoin', 'globalAlpha'];
function contextOf(recorder: Recorder): unknown {
  return new Proxy(recorder, {
    get(target, key) {
      const name = String(key);
      if (PEN_KEYS.includes(name)) return target.get(name as keyof Pen);
      const method: unknown = Reflect.get(target, key);
      if (typeof method !== 'function') throw new Error(`The canvas order ${name} is not supported`);
      return method.bind(target);
    },
    set(target, key, value) {
      if (!PEN_KEYS.includes(String(key))) throw new Error(`The canvas setting ${String(key)} is not supported`);
      target.set(key as keyof Pen, value);
      return true;
    },
  });
}

/** Stands for a canvas on which the draft draws a stamp. */
class Sheet {
  width = 0;
  height = 0;
  readonly recorder = new Recorder();
  getContext(): unknown { return contextOf(this.recorder); }
}

interface HouseShape { x: number; y: number; angle: number; w: number; h: number; tone: number; hasWing: boolean }
interface Draft {
  TOWN: { DRAW: Record<string, Draw>; TOOLS: { shape: (c: unknown, points: number[][], fill: string, width?: number) => void; box: (x: number, y: number, w: number, h: number) => number[][]; tree: (c: unknown, x: number, y: number, r: number) => void }; drawHouse: (c: unknown, house: HouseShape) => void; drawGranary: Draw };
  MODERN: { DRAW: Record<string, Draw>; house: (c: unknown, house: HouseShape) => void; granary: Draw; lawn: string };
}

function loadDraft(): Draft {
  const window: Record<string, unknown> = { LAND: {} };
  const context = vm.createContext({ window, document: { createElement: () => new Sheet() } });
  const read = (file: string) => readFileSync(path.join(DRAFT, file), 'utf8');
  const OPENING = 'window.TOWN = {';
  const old = read('ve-tinh.js');
  if (!old.includes(OPENING)) throw new Error('The draft has changed: nothing exports its drawings');
  // Two drawings that the draft keeps to itself.
  vm.runInContext(old.replace(OPENING, `${OPENING} drawHouse, drawGranary,`), context);
  vm.runInContext(read('ve-tinh-hien-dai.js'), context);
  return window as unknown as Draft;
}

function write(look: string, id: string, size: number, draw: Draw): void {
  const recorder = new Recorder();
  draw(contextOf(recorder));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${-size / 2} ${-size / 2} ${size} ${size}" stroke-miterlimit="10">${recorder.items.join('')}</svg>\n`;
  writeFileSync(path.join(OUT, look, `${id}.svg`), svg);
}

const { TOWN, MODERN } = loadDraft();
const { shape, box, tree } = TOWN.TOOLS;
const HOUSE = { x: 0, y: 0, angle: 0, w: 7, h: 4.7 };
const lawnOf = (color: string): Draw => (c) => {
  shape(c, box(-17, -16, 34, 32), color, 0);
  tree(c, -7, 5, 3.6);
  tree(c, -2, 8, 2.6);
  tree(c, 8, -6, 3);
};

const LOOKS = [
  { look: 'old', art: TOWN.DRAW, granary: TOWN.drawGranary, lawn: '#cfc89f', house: TOWN.drawHouse, houses: [false, true].flatMap((hasWing) => Array.from({ length: OLD_COLORS }, (_, i) => ({ ...HOUSE, hasWing, tone: (i + 0.5) / OLD_COLORS }))) },
  { look: 'modern', art: MODERN.DRAW, granary: MODERN.granary, lawn: MODERN.lawn, house: MODERN.house, houses: [...Array.from({ length: MODERN_COLORS }, (_, i) => ({ ...HOUSE, hasWing: false, tone: (i + 0.5) / MODERN_COLORS })), { ...HOUSE, hasWing: true, tone: 0 }] },
];
for (const { look, art, granary, lawn, house, houses } of LOOKS) {
  mkdirSync(path.join(OUT, look), { recursive: true });
  for (const [id, draw] of Object.entries(art)) {
    if (BY_CODE.includes(id)) continue;
    if (id === 'ruong') {
      write(look, id, GRANARY_SIZE, granary);
      continue;
    }
    write(look, id, SIZES[id] ?? SIZE, draw);
  }
  houses.forEach((one, i) => write(look, `house-${i}`, HOUSE_SIZE, (c) => house(c, one)));
  write(look, 'tree', TREE_SIZE, (c) => tree(c, 0, 0, 4));
  write(look, 'lawn', SIZE, lawnOf(lawn));
}
