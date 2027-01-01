// Generates packs-stress/: a synthetic world of 10,082 provinces for `npm run bench`.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { encodeRaster } from './lib/raster.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'packs-stress');
const [WIDTH, HEIGHT, COLS, ROWS] = [8192, 4096, 142, 71];
const COUNT = COLS * ROWS;
const [NATION_COLS, NATION_ROWS] = [18, 12];

let seed = 12345;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

const cellW = WIDTH / COLS;
const cellH = HEIGHT / ROWS;
const centres = Array.from({ length: COUNT }, (_, i) => [((i % COLS) + 0.1 + random() * 0.8) * cellW, (Math.floor(i / COLS) + 0.1 + random() * 0.8) * cellH]);

// Nearest centre, looked up through wobbled coordinates so borders are irregular.
const ids = new Uint16Array(WIDTH * HEIGHT);
for (let y = 0; y < HEIGHT; y++) {
  for (let x = 0; x < WIDTH; x++) {
    const wx = x + 5 * Math.sin(y * 0.11) + 3 * Math.sin(y * 0.37 + x * 0.05);
    const wy = y + 5 * Math.sin(x * 0.13) + 3 * Math.sin(x * 0.31 + y * 0.07);
    const gx = Math.max(0, Math.min(COLS - 1, Math.floor(wx / cellW)));
    const gy = Math.max(0, Math.min(ROWS - 1, Math.floor(wy / cellH)));
    let best = 0;
    let bestDistance = Infinity;
    for (let j = Math.max(0, gy - 1); j <= Math.min(ROWS - 1, gy + 1); j++) {
      for (let i = Math.max(0, gx - 1); i <= Math.min(COLS - 1, gx + 1); i++) {
        const k = j * COLS + i;
        const dx = centres[k][0] - wx;
        const dy = centres[k][1] - wy;
        const distance = dx * dx + dy * dy;
        if (distance >= bestDistance) continue;
        bestDistance = distance;
        best = k;
      }
    }
    ids[y * WIDTH + x] = best + 1;
  }
}

rmSync(OUT, { recursive: true, force: true });
for (const dir of ['rules/co-ban', 'units/sau-thoi-ky', 'symbols/ban-do-tac-chien']) cpSync(path.join(ROOT, 'packs', dir), path.join(OUT, dir), { recursive: true });
const write = (file, content) => {
  mkdirSync(path.dirname(path.join(OUT, file)), { recursive: true });
  writeFileSync(path.join(OUT, file), content);
};
const json = (file, value) => write(file, JSON.stringify(value));

const nationOf = (i) => Math.floor((Math.floor(i / COLS) * NATION_ROWS) / ROWS) * NATION_COLS + Math.floor(((i % COLS) * NATION_COLS) / COLS);
const nations = Array.from({ length: NATION_COLS * NATION_ROWS }, (_, n) => ({
  id: `nuoc-${n}`, name: `Nước ${n}`, capital: `tinh-${Array.from({ length: COUNT }, (_, i) => i).find((i) => nationOf(i) === n)}`,
  color: `#${[53, 97, 31].map((m) => (90 + ((n * m) % 150)).toString(16).padStart(2, '0')).join('')}`,
}));
const provinceIds = centres.map((_, i) => `tinh-${i}`);
// Cells of the grid that touch, corners included. Borders are not needed: only the turn reads these links.
const links = provinceIds.flatMap((a, i) =>
  [[1, 0], [-1, 1], [0, 1], [1, 1]]
    .map(([dx, dy]) => [(i % COLS) + dx, Math.floor(i / COLS) + dy])
    .filter(([x, y]) => x >= 0 && x < COLS && y < ROWS)
    .map(([x, y]) => ({ a, b: provinceIds[y * COLS + x], border: [] })));

json('maps/thu-tai/pack.json', { id: 'thu-tai', type: 'maps', name: 'Thử tải', format: 1 });
json('maps/thu-tai/map.json', {
  unitKm: 4.9, home: [3500, 1800, 4700, 2500], bounds: [0, 0, WIDTH, HEIGHT], zoom: { max: 36, names: 0.3, mid: 0.6, near: 3, close: 8.5 },
  provinces: centres.map(([x, y], i) => ({ id: provinceIds[i], name: `Tỉnh ${i}`, modern: '', px: i + 1, x: Math.round(x), y: Math.round(y) })),
  tiles: [
    { layer: 'base', file: 'base-0.u16.gz', x: 0, y: 0, w: WIDTH, h: HEIGHT, cols: 64, rows: 32 },
    { layer: 'provinces', file: 'provinces-0.u16.gz', x: 0, y: 0, w: WIDTH, h: HEIGHT, cols: WIDTH, rows: HEIGHT },
  ],
  links, regions: [], rivers: [], mountains: [], labels: [],
});
json('maps/thu-tai/outlines.json', Object.fromEntries(centres.map(([x, y], i) => [provinceIds[i], [[[x - 20, y - 20], [x + 20, y - 20], [x + 20, y + 20], [x - 20, y + 20]]]])));
write('maps/thu-tai/provinces-0.u16.gz', encodeRaster(ids));
write('maps/thu-tai/base-0.u16.gz', encodeRaster(new Uint16Array(64 * 32).fill(1)));
json('campaigns/thu-tai/pack.json', { id: 'thu-tai', type: 'campaigns', name: 'Thử tải 10.000 tỉnh', format: 1 });
json('campaigns/thu-tai/campaign.json', {
  map: 'thu-tai', rules: 'co-ban', units: 'sau-thoi-ky', symbols: 'ban-do-tac-chien', era: 'the-ky-10', defaultFaction: nations[0].id, factions: nations,
  population: Object.fromEntries(provinceIds.map((id) => [id, 10_000])),
  owners: Object.fromEntries(provinceIds.map((id, i) => [id, nations[nationOf(i)].id])),
  buildings: Object.fromEntries(provinceIds.map((id, i) => [id, i % 5 === 0 ? ['thanh', 'tuong', 'trai', 'ruong'] : ['ruong']])), regionColors: {},
});
console.log(`packs-stress/: ${COUNT} tỉnh, ${nations.length} phe`);
