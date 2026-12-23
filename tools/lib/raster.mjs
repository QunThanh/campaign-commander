import { gzipSync } from 'node:zlib';

/**
 * Fills polygon rings into a uint16 grid with the even-odd rule, sampling at cell centres.
 * box = [x, y, width, height] of the grid in world units.
 */
export function fillRings(target, cols, rows, [x0, y0, w, h], rings, value) {
  const sx = cols / w;
  const sy = rows / h;
  const crossings = Array.from({ length: rows }, () => null);
  for (const ring of rings ?? []) {
    for (let i = 0; i < ring.length; i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[(i + 1) % ring.length];
      const top = Math.max(0, Math.ceil((Math.min(ay, by) - y0) * sy - 0.5));
      const bottom = Math.min(rows - 1, Math.floor((Math.max(ay, by) - y0) * sy - 0.5));
      for (let row = top; row <= bottom; row++) {
        const y = y0 + (row + 0.5) / sy;
        if (ay <= y === by <= y) continue;
        (crossings[row] ??= []).push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
    }
  }
  crossings.forEach((xs, row) => {
    if (!xs) return;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil((xs[k] - x0) * sx - 0.5));
      const to = Math.min(cols, Math.ceil((xs[k + 1] - x0) * sx - 0.5));
      if (to > from) target.fill(value, row * cols + from, row * cols + to);
    }
  });
}

/** Packs a uint16 grid into the *.u16.gz format read by src/core/packs/raster.ts. */
export const encodeRaster = (data) => gzipSync(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { level: 9 });
