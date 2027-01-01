import type { Raster, Tile } from './types.ts';

/** Unpacks a gzipped grid of little-endian uint16 values, row by row from the top. */
export async function decodeRaster(gz: Uint8Array, cols: number, rows: number): Promise<Uint16Array> {
  const stream = new Blob([gz as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  const expected = cols * rows * 2;
  if (buffer.byteLength !== expected) throw new Error(`Ảnh mã phải có ${cols} × ${rows} điểm (${expected} byte), file này có ${buffer.byteLength} byte.`);
  return new Uint16Array(buffer);
}

/** The number a layer shows at a point in world units, 0 for none. */
export function codeAt(rasters: readonly Raster[], layer: Tile['layer'], x: number, y: number): number {
  for (const { tile, data } of rasters) {
    if (tile.layer !== layer) continue;
    const col = Math.floor(((x - tile.x) / tile.w) * tile.cols);
    const row = Math.floor(((y - tile.y) / tile.h) * tile.rows);
    if (!(col >= 0 && row >= 0 && col < tile.cols && row < tile.rows)) continue;
    const code = data[row * tile.cols + col] ?? 0;
    if (code > 0) return code;
  }
  return 0;
}
