import type { PackSource } from '../core/packs/source.ts';
import type { BattleKind, SymbolStyle } from '../core/packs/types.ts';

const PLACEHOLDER_SIZE = 100;
const SIZES = [256, 128, 64, 32]; // device pixels, largest first

function placeholder(ink: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PLACEHOLDER_SIZE;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  context.fillStyle = '#fff';
  context.fillRect(4, 4, 92, 92);
  context.strokeStyle = context.fillStyle = ink;
  context.lineWidth = 6;
  context.strokeRect(7, 7, 86, 86);
  context.font = '700 70px "Saira Condensed", sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText('?', 50, 54);
  return canvas;
}

/** Redraws an image once as square bitmaps, so detailed SVGs cost nothing while the map moves. */
function rasterise(image: CanvasImageSource, width: number, height: number): HTMLCanvasElement[] {
  const levels: HTMLCanvasElement[] = [];
  for (const size of SIZES) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) return levels;
    context.imageSmoothingQuality = 'high';
    const larger = levels.at(-1);
    levels.push(canvas);
    if (larger) {
      context.drawImage(larger, 0, 0, size, size);
      continue;
    }
    const scale = Math.min(size / width, size / height);
    context.drawImage(image, (size - width * scale) / 2, (size - height * scale) / 2, width * scale, height * scale);
  }
  return levels;
}

/** Null when it cannot be read or shows nothing. */
export async function decodeSvg(svg: string): Promise<HTMLImageElement | null> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    // An SVG with zero width or height loads but shows nothing.
    return image.naturalWidth > 0 && image.naturalHeight > 0 ? image : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Pictures of buildings, units, and marks for what goes on in a province, and of events that stop the time. */
export type SymbolKind = 'buildings' | 'units' | 'marks' | 'events';

/** Reads a picture from the first folder that has it. Buildings may look different in every era. */
export async function readSymbol(source: PackSource, dirs: readonly string[], era: string, kind: SymbolKind | `battle/${BattleKind}`, id: string): Promise<string | null> {
  const files = kind === 'buildings' ? [`${id}-${era}`, id] : [id];
  for (const path of dirs.flatMap((dir) => files.map((file) => `${dir}/${kind}/${file}.svg`))) {
    const svg = await source.readText(path);
    if (svg !== null) return svg;
  }
  return null;
}
export const tint = (svg: string, cloth: string, field: string): string => svg.replaceAll('#CLOTH', cloth).replaceAll('#FIELD', field);

/** Loads images of a symbols pack on demand, tinted by replacing #CLOTH, the colour of the symbol, and #FIELD, the ground it stands on. */
export class SymbolSet {
  /** Images that are absent or unreadable, as "kind/id". */
  readonly missing: string[] = [];
  private readonly source: PackSource;
  private readonly dirs: string[];
  private readonly era: string;
  private readonly onReady: () => void;
  private readonly fallback: HTMLCanvasElement[];
  private readonly images = new Map<string, HTMLCanvasElement[] | null>();

  constructor(source: PackSource, dirs: string[], style: SymbolStyle, era: string, onReady: () => void) {
    this.source = source;
    this.dirs = dirs;
    this.era = era;
    this.onReady = onReady;
    this.fallback = rasterise(placeholder(style.ink), PLACEHOLDER_SIZE, PLACEHOLDER_SIZE);
  }

  /** A square image of at least `size` device pixels where possible, or null while it is still loading and for marks the pack does not have. */
  get(kind: SymbolKind, id: string, cloth: string, size: number, field = '#ffffff'): CanvasImageSource | null {
    const key = `${kind}/${id}/${cloth}/${field}`;
    const levels = this.images.get(key);
    if (levels !== undefined) return levels?.findLast((level) => level.width >= size) ?? levels?.[0] ?? null;
    this.images.set(key, null);
    void this.load(kind, id, cloth, field).then((loaded) => {
      this.images.set(key, loaded);
      this.onReady();
    });
    return null;
  }

  private async load(kind: SymbolKind, id: string, cloth: string, field: string): Promise<HTMLCanvasElement[]> {
    const svg = await readSymbol(this.source, this.dirs, this.era, kind, id);
    if (svg === null && kind === 'marks') return [];
    const image = svg === null ? null : await decodeSvg(tint(svg, cloth, field));
    if (image) return rasterise(image, image.naturalWidth, image.naturalHeight);
    const name = `${kind}/${id}`;
    if (!this.missing.includes(name)) this.missing.push(name);
    return this.fallback;
  }
}
