import type { PackSource } from '../../core/packs/source.ts';
import type { BattleKind, Bundle } from '../../core/packs/types.ts';
import { decodeSvg, readSymbol, tint } from '../symbols.ts';

export const PICTURES = ['foot', 'mounted', 'arrow', 'engine', 'shot', 'wall', 'ruin'] as const;
export type PictureId = (typeof PICTURES)[number];
/** The side of a frame in pixels of the map, beside cards of 27 px. */
export const SIDES: Record<PictureId, number> = { foot: 56, mounted: 112, arrow: 24, engine: 96, shot: 16, wall: 176, ruin: 176 };

/** How battles of the era of a campaign look. */
export const battleKind = ({ campaign, style }: Bundle): BattleKind => style.battleEras?.[campaign.era] ?? 'melee';

/** Square frames side by side. */
export interface Sheet {
  image: CanvasImageSource;
  /** Device pixels of a frame's side. */
  cell: number;
  frames: number;
}

/** Device pixels for each pixel of the map: enough for the largest cards on a sharp screen. */
const SHARPNESS = 3;
const MAX_CELL = 384;
const MAX_WIDTH = 8192;

function rasterise(image: HTMLImageElement, id: PictureId): Sheet | null {
  const frames = Math.max(1, Math.round(image.naturalWidth / image.naturalHeight));
  const cell = Math.floor(Math.min(SIDES[id] * SHARPNESS, MAX_CELL, MAX_WIDTH / frames));
  const canvas = document.createElement('canvas');
  canvas.width = cell * frames;
  canvas.height = cell;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { image: canvas, cell, frames };
}

/** The pictures of battles in a symbols pack, in the colours of the sides. What a pack does not have is left out of the scene without a word. */
export class BattlePictures {
  private readonly source: PackSource;
  private readonly dirs: readonly string[];
  private readonly kind: BattleKind;
  private readonly onReady: () => void;
  /** Null while loading, and for good when there is none. */
  private readonly sheets = new Map<string, Sheet | null>();

  constructor(source: PackSource, dirs: readonly string[], kind: BattleKind, onReady: () => void) {
    this.source = source;
    this.dirs = dirs;
    this.kind = kind;
    this.onReady = onReady;
  }

  /** Reads ahead, so that a scene does not begin without its soldiers. */
  prepare(colors: readonly string[]): void {
    for (const color of colors) for (const id of PICTURES) this.get(id, color);
  }

  get(id: PictureId, cloth: string): Sheet | null {
    const key = `${id}/${cloth}`;
    const known = this.sheets.get(key);
    if (known !== undefined) return known;
    this.sheets.set(key, null);
    void this.load(id, cloth).then((sheet) => {
      if (!sheet) return;
      this.sheets.set(key, sheet);
      this.onReady();
    });
    return null;
  }

  private async load(id: PictureId, cloth: string): Promise<Sheet | null> {
    const svg = await readSymbol(this.source, this.dirs, '', `battle/${this.kind}`, id);
    const image = svg === null ? null : await decodeSvg(tint(svg, cloth, '#ffffff'));
    return image && rasterise(image, id);
  }
}
