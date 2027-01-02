import type { Box, Bundle, Raster } from '../core/packs/types.ts';
import type { View } from '../core/view.ts';

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const BORDER_SHADE = 0.45;

/** Colours as they lie in the memory of an image, so that a pixel is one number. */
const packed = (colors: readonly number[][]): Uint32Array => new Uint32Array(new Uint8ClampedArray(colors.flatMap(([r = 0, g = 0, b = 0]) => [r, g, b, 255])).buffer);

/** The code of a raster layer under a point of the world, or 0. */
function codeAt(rasters: readonly Raster[], x: number, y: number): number {
  for (const { tile, data } of rasters) {
    const [col, row] = [Math.floor(((x - tile.x) / tile.w) * tile.cols), Math.floor(((y - tile.y) / tile.h) * tile.rows)];
    if (col < 0 || row < 0 || col >= tile.cols || row >= tile.rows) continue;
    const code = data[row * tile.cols + col] ?? 0;
    if (code > 0) return code;
  }
  return 0;
}

/** What the small map shows: `owner` as in the state, `colors` by faction, and `tints` by province when they go before those. */
export interface MiniLook { owner: readonly number[]; colors: readonly string[]; tints?: readonly string[] | null }

/** A part of the map without details, in the colours of the owners or of its provinces. Drawn again only when these change, in one plain pass over its pixels. */
export class MiniMap {
  private readonly canvas: HTMLCanvasElement;
  private readonly bundle: Bundle;
  private readonly area: Box;
  /** Province under every pixel, or -1. */
  private provinces = new Int32Array(0);
  /** Everything that never changes: sea and foreign land. */
  private ground = new Uint32Array(0);
  private image: ImageData | null = null;
  private drawn: { owner: readonly number[]; tints: readonly string[] | null } | null = null;

  constructor(canvas: HTMLCanvasElement, bundle: Bundle, area: Box) {
    this.canvas = canvas;
    this.bundle = bundle;
    this.area = area;
  }

  draw(dpr: number, { owner, colors: sides, tints = null }: MiniLook): void {
    const { canvas, bundle: { style } } = this;
    const [width, height] = [Math.round(canvas.clientWidth * dpr), Math.round(canvas.clientHeight * dpr)];
    if (width === 0 || height === 0) return;
    if (canvas.width !== width || canvas.height !== height || this.provinces.length === 0) this.measure(width, height);
    const context = canvas.getContext('2d');
    if (!this.image || !context || (this.drawn?.owner === owner && this.drawn.tints === tints)) return;
    this.drawn = { owner, tints };
    const { provinces, ground, image } = this;
    // Either one colour for each owner, or one for each province.
    const colors = (tints ?? [style.unowned, ...sides]).map(channels);
    const [fill, border] = [packed(colors), packed(colors.map((color) => color.map((channel) => channel * BORDER_SHADE)))];
    const pixels = new Uint32Array(image.data.buffer);
    /** Another country next to it: land nobody holds counts, sea and foreign land do not. */
    const differs = (pixel: number, own: number): boolean => {
      const other = provinces[pixel] ?? -1;
      return other >= 0 && (owner[other] ?? 0) !== own;
    };
    // This runs while the player plays: no arrays or closures per pixel.
    for (let i = 0; i < pixels.length; i++) {
      const province = provinces[i] ?? -1;
      if (province < 0) {
        pixels[i] = ground[i] ?? 0;
        continue;
      }
      const own = owner[province] ?? 0;
      pixels[i] = (differs(i - 1, own) || differs(i - width, own) ? border : fill)[tints ? province : own] ?? 0;
    }
    context.putImageData(image, 0, 0);
  }

  /** Where the camera looks, as shares of the little map: left, top, width, height. */
  frameOf(view: View): Box {
    const [x0, y0, x1, y1] = this.area;
    const [w, h] = [x1 - x0, y1 - y0];
    return [(view.x - x0) / w, (view.y - y0) / h, view.w / view.k / w, view.h / view.k / h];
  }

  private measure(width: number, height: number): void {
    Object.assign(this.canvas, { width, height });
    const { map, campaign, style, rasters } = this.bundle;
    const [base, provinces] = (['base', 'provinces'] as const).map((layer) => rasters.filter(({ tile }) => tile.layer === layer)) as [Raster[], Raster[]];
    const regions = new Map(map.regions.map(({ code }, i) => [code, i + 2]));
    const colors = packed([style.sea, style.land, ...map.regions.map(({ id }) => campaign.regionColors[id] ?? style.land)].map(channels));
    const byPx = new Map(map.provinces.map(({ px }, i) => [px, i]));
    const [x0, y0, x1, y1] = this.area;
    this.provinces = new Int32Array(width * height);
    this.ground = new Uint32Array(width * height);
    this.image = new ImageData(width, height);
    this.drawn = null;
    for (let i = 0; i < this.provinces.length; i++) {
      const x = x0 + (((i % width) + 0.5) / width) * (x1 - x0);
      const y = y0 + ((Math.floor(i / width) + 0.5) / height) * (y1 - y0);
      this.provinces[i] = byPx.get(codeAt(provinces, x, y)) ?? -1;
      const code = codeAt(base, x, y);
      this.ground[i] = colors[code === 0 ? 0 : (regions.get(code) ?? 1)] ?? 0;
    }
  }
}
