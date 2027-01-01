import type { PackSource } from '../../core/packs/source.ts';
import type { Bundle, TownLook } from '../../core/packs/types.ts';
import { decodeSvg } from '../symbols.ts';

/** How towns of the era of a campaign look. */
export const townLook = ({ campaign, style }: Bundle): TownLook => style.townEras?.[campaign.era] ?? 'old';

/** Device pixels for each length of the town: from afar, and close up. Never much sharper than it is shown, or it would flicker. */
const SHARPNESS = [2, 6] as const;
const CLOSE_UP = 0.9;

/** Reads a drawing from the first folder that has it. A modern town takes what it lacks from the old ones, never the other way round. */
export async function readTownPicture(source: PackSource, dirs: readonly string[], look: TownLook, id: string): Promise<string | null> {
  const looks: readonly TownLook[] = look === 'old' ? ['old'] : [look, 'old'];
  for (const path of looks.flatMap((one) => dirs.map((dir) => `${dir}/town/${one}/${id}.svg`))) {
    const svg = await source.readText(path);
    if (svg !== null) return svg;
  }
  return null;
}

/** One drawing at each sharpness, and how long its sides are in the town. */
interface Picture { sheets: HTMLCanvasElement[]; w: number; h: number }

function rasterise(image: HTMLImageElement): Picture {
  const [w, h] = [image.naturalWidth, image.naturalHeight];
  const sheets = SHARPNESS.map((sharpness) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(w * sharpness);
    canvas.height = Math.ceil(h * sharpness);
    const context = canvas.getContext('2d');
    if (!context) return canvas;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  });
  return { sheets, w, h };
}

/** The drawings of towns in a symbols pack, read on demand. What a pack does not have is left out without a word. */
export class TownPictures {
  private readonly source: PackSource;
  private readonly dirs: readonly string[];
  private readonly look: TownLook;
  private readonly onReady: () => void;
  /** Null while loading, and for good when there is none. */
  private readonly pictures = new Map<string, Picture | null>();

  constructor(source: PackSource, dirs: readonly string[], look: TownLook, onReady: () => void) {
    this.source = source;
    this.dirs = dirs;
    this.look = look;
    this.onReady = onReady;
  }

  /** Draws around (0, 0) in lengths of the town, `scale` pixels of the window each. False when there is nothing to draw, or not yet. */
  draw(c: CanvasRenderingContext2D, id: string, scale: number): boolean {
    const picture = this.get(id);
    const sheet = picture?.sheets[scale > CLOSE_UP ? 1 : 0];
    if (!picture || !sheet) return false;
    const { w, h } = picture;
    c.drawImage(sheet, -w / 2, -h / 2, w, h);
    return true;
  }

  private get(id: string): Picture | null {
    const known = this.pictures.get(id);
    if (known !== undefined) return known;
    this.pictures.set(id, null);
    void this.load(id).then((picture) => {
      if (!picture) return;
      this.pictures.set(id, picture);
      this.onReady();
    });
    return null;
  }

  private async load(id: string): Promise<Picture | null> {
    const svg = await readTownPicture(this.source, this.dirs, this.look, id);
    const image = svg === null ? null : await decodeSvg(svg);
    return image && rasterise(image);
  }
}
