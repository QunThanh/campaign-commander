/** Unpacks a gzipped grid of little-endian uint16 values, row by row from the top. */
export async function decodeRaster(gz: Uint8Array, cols: number, rows: number): Promise<Uint16Array> {
  const stream = new Blob([gz as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  const expected = cols * rows * 2;
  if (buffer.byteLength !== expected) throw new Error(`Ảnh mã phải có ${cols} × ${rows} điểm (${expected} byte), file này có ${buffer.byteLength} byte.`);
  return new Uint16Array(buffer);
}
