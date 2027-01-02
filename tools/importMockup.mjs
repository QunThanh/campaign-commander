// Turns the browser mockup in tools/mockup into packs. Usage: npm run import:mockup [-- --force] [-- --out <folder>]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { encodeRaster, fillRings } from './lib/raster.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const outFlag = process.argv.indexOf('--out');
const PACKS = outFlag > 0 ? path.resolve(process.argv[outFlag + 1]) : path.join(ROOT, 'packs');
if (existsSync(path.join(PACKS, 'maps/bac-bo')) && !process.argv.includes('--force')) {
  console.error('packs/ đã có dữ liệu. Chạy lại sẽ ghi đè các chỉnh sửa bằng tay; nếu chắc chắn, thêm: -- --force');
  process.exit(1);
}

// ---------- Read the mockup: plain scripts that share one global scope ----------
const read = (file) => readFileSync(path.join(ROOT, 'tools/mockup', file), 'utf8');
const scripts = ['data/map.js', ...['00-core', '01-units', '03-symbols', '05-map-data'].map((name) => `src/js/${name}.js`)];
const context = vm.createContext({
  matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem: () => {} },
  document: {},
  Path2D: class { constructor(d) { this.d = d; } },
});
/** Drawings of peasants with simple weapons, one per era, built with the mockup's own drawing functions. The sash shows whose they are. */
const LEVIES = `const SASH = sh('M23.6 33h16.8l.5 5H23.2z', CL);
const LEVIES = [
  ['Gậy gỗ', man({ cloth: '#b9a27c', armor: SASH, front: ln('M46 57L46 10', WD, 3.4) })],
  ['Giáo tre', man({ hat: 'none', cloth: '#b9a27c', armor: SASH, front: ln('M46 57L46 6', '#b7a24a', 2.8) + sh('M44.6 8L46-1l1.4 9z', '#b7a24a') })],
  ['Câu liêm', man({ hat: 'non', cloth: '#a58a63', armor: SASH, front: ln('M46 57L46 8', WD, 2.8) + ln('M46 10q9-5 10 4', IR, 3) })],
  ['Đinh ba', man({ hat: 'non', cloth: '#a58a63', armor: SASH, pants: '#4a4038', front: ln('M46 57L46 8', WD, 2.8) + ln('M41 2v7h10V2M46 9V0', IR, 2.4) })],
  ['Mã tấu', man({ hat: 'non', cloth: '#8c7355', armor: SASH, pants: '#4a4038', front: sh('M44 33L52 10l6-3-1 7-9 20z', '#c5cdd1') })],
  ['Súng kíp', man({ hat: 'non', cloth: '#6b5a48', armor: SASH, pants: '#4a4038', over: gun(), arm: 'M38 25L45 29' })],
];`;
const mock = vm.runInContext(`${scripts.map(read).join('\n;\n')}\n;${LEVIES}\n;({ G, ROWS, ERA, BLD, GL, LORD, RIV, LL, levies: LEVIES })`, context);
const { G, ROWS, ERA, BLD, GL, LORD, RIV, LL, levies } = mock;

// ---------- Helpers ----------
const slug = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const round = (n, digits = 1) => Number(n.toFixed(digits));
const lines = (d) => d.split(/[MZ]+/).filter(Boolean).map((part) => part.split('L').map((pair) => pair.trim().split(' ').map((n) => round(Number(n)))));

const write = (file, content) => {
  const full = path.join(PACKS, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
};
/** One line per list item or map entry, so the files stay readable and easy to edit by hand. */
const layout = (value) => {
  const entries = Object.entries(value).map(([key, item]) => {
    const nested = typeof item === 'object' && item !== null && Object.values(item).some((v) => typeof v === 'object');
    if (!nested) return `  ${JSON.stringify(key)}: ${JSON.stringify(item)}`;
    const [open, close] = Array.isArray(item) ? '[]' : '{}';
    const rows = Array.isArray(item) ? item.map((v) => JSON.stringify(v)) : Object.entries(item).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`);
    return `  ${JSON.stringify(key)}: ${open}\n    ${rows.join(',\n    ')}\n  ${close}`;
  });
  return `{\n${entries.join(',\n')}\n}\n`;
};
const json = (file, value) => write(file, layout(value));
const manifest = (type, id, name, more = {}) => json(`${type}/${id}/pack.json`, { id, type, name, format: 1, ...more });

// ---------- Map ----------
const provinceId = G.prov.map((p) => slug(p.n));
const outlines = Object.fromEntries(G.prov.map((p, i) => [provinceId[i], lines(p.d)]));

const provinceTile = { layer: 'provinces', file: 'provinces-0.u16.gz', x: 290, y: 52, w: 840, h: 1086, cols: 3360, rows: 4344 };
const baseTile = { layer: 'base', file: 'base-0.u16.gz', x: -500, y: -150, w: 2150, h: 3300, cols: 4300, rows: 6600 };
const paint = (tile, shapes) => {
  const data = new Uint16Array(tile.cols * tile.rows);
  for (const [rings, value] of shapes) fillRings(data, tile.cols, tile.rows, [tile.x, tile.y, tile.w, tile.h], rings, value);
  write(`maps/bac-bo/${tile.file}`, encodeRaster(data));
  return data;
};
const provinceCodes = paint(provinceTile, G.prov.map((p, i) => [outlines[provinceId[i]], i + 1]));
const baseCodes = paint(baseTile, [[lines(G.land), 1], [lines(G.dl), 2], [lines(G.nh), 3], [lines(G.ct), 4]]);

// Sea zones of the game, about as large as five provinces each: [px, id, name, corners, centre]. The names only tell where they are.
const CORNERS = {
  A: [1000, 485], B1: [1115, 605], E1: [1230, 605], N1: [1265, 400], N0: [985, 400], C1: [840, 655], J2: [1000, 715], C2: [728, 767], J3: [885, 845], J4: [1020, 800],
  J5: [885, 985], J6: [1130, 850], E2: [1190, 850], J7: [1045, 1020], C3: [762, 1062], S1: [850, 1170], S2: [1000, 1170], S3: [1190, 1100], W1: [640, 790], W2: [640, 1000], K1: [840, 480], K2: [735, 690],
};
const corners = (names) => names.split(' ').map((name) => CORNERS[name]);
const SEAS = [
  [1001, 'dong-bac-vinh', 'Đông bắc vịnh', 'N0 N1 E1 B1 A', [1156, 512]],
  [1002, 'bac-vinh', 'Bắc vịnh', 'K1 A B1 J2 C1', [984, 624]],
  [1003, 'tay-bac-vinh', 'Tây bắc vịnh', 'C1 J2 J4 J3 C2 K2', [864, 748]],
  [1004, 'tay-vinh', 'Tây vịnh', 'C2 J3 J5 C3 W2 W1', [788, 916]],
  [1005, 'tay-nam-vinh', 'Tây nam vịnh', 'C3 J5 J7 S2 S1', [908, 1076]],
  [1006, 'giua-vinh', 'Giữa vịnh', 'J3 J4 J6 J7 J5', [1000, 904]],
  [1007, 'dong-vinh', 'Đông vịnh', 'B1 E1 E2 J6 J4 J2', [1116, 732]],
  [1008, 'dong-nam-vinh', 'Đông nam vịnh', 'J6 E2 S3 S2 J7', [1116, 1040]],
];
const COASTS = {
  'dong-bac-vinh': ['Tô Mậu', 'Vân Đồn'], 'bac-vinh': ['Vân Đồn', 'Hải Đông', 'An Biên', 'Bố Hải Khẩu'], 'tay-bac-vinh': ['Bố Hải Khẩu', 'Hải Thanh', 'Đại Hoàng'],
  'tay-vinh': ['Cửu Chân', 'Nông Cống', 'Diễn Châu', 'Hoan Châu', 'Phúc Lộc'], 'tay-nam-vinh': ['Phúc Lộc'],
};
const SEA_BORDERS = [
  ['dong-bac-vinh', 'bac-vinh', 'A B1'], ['dong-bac-vinh', 'dong-vinh', 'B1 E1'], ['bac-vinh', 'dong-vinh', 'B1 J2'], ['bac-vinh', 'tay-bac-vinh', 'J2 C1'], ['tay-bac-vinh', 'dong-vinh', 'J2 J4'],
  ['tay-bac-vinh', 'giua-vinh', 'J4 J3'], ['tay-bac-vinh', 'tay-vinh', 'J3 C2'], ['tay-vinh', 'giua-vinh', 'J3 J5'], ['tay-vinh', 'tay-nam-vinh', 'J5 C3'], ['giua-vinh', 'dong-vinh', 'J4 J6'],
  ['giua-vinh', 'dong-nam-vinh', 'J6 J7'], ['tay-nam-vinh', 'giua-vinh', 'J7 J5'], ['dong-vinh', 'dong-nam-vinh', 'J6 E2'], ['tay-nam-vinh', 'dong-nam-vinh', 'J7 S2'],
];
const seaTile = { layer: 'seas', file: 'seas-0.u16.gz', x: 640, y: 400, w: 640, h: 780, cols: 1280, rows: 1560 };
const codeIn = (tile, data, x, y) => {
  const [col, row] = [Math.floor(((x - tile.x) / tile.w) * tile.cols), Math.floor(((y - tile.y) / tile.h) * tile.rows)];
  return col < 0 || row < 0 || col >= tile.cols || row >= tile.rows ? 0 : data[row * tile.cols + col];
};
const isLand = (x, y) => codeIn(provinceTile, provinceCodes, x, y) !== 0 || codeIn(baseTile, baseCodes, x, y) !== 0;
const seaCodes = new Uint16Array(seaTile.cols * seaTile.rows);
for (const [px, , , outline] of SEAS) fillRings(seaCodes, seaTile.cols, seaTile.rows, [seaTile.x, seaTile.y, seaTile.w, seaTile.h], [corners(outline)], px);
seaCodes.forEach((code, i) => {
  const x = seaTile.x + ((i % seaTile.cols) + 0.5) * (seaTile.w / seaTile.cols);
  const y = seaTile.y + (Math.floor(i / seaTile.cols) + 0.5) * (seaTile.h / seaTile.rows);
  if (code !== 0 && isLand(x, y)) seaCodes[i] = 0;
});
write(`maps/bac-bo/${seaTile.file}`, encodeRaster(seaCodes));
/** A border between two zones, without the ends that lie on land. */
const atSea = ([[ax, ay], [bx, by]]) => {
  const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * 2);
  const points = Array.from({ length: steps + 1 }, (_, i) => [round(ax + ((bx - ax) * i) / steps), round(ay + ((by - ay) * i) / steps)]).filter(([x, y]) => !isLand(x, y));
  return [points[0], points.at(-1)];
};
const seaLinks = [
  ...Object.entries(COASTS).flatMap(([sea, provinces]) => provinces.map((name) => ({ a: slug(name), b: sea, border: [] }))),
  ...SEA_BORDERS.map(([a, b, edge]) => ({ a, b, border: atSea(corners(edge)) })),
];

const at = (lon, lat) => { const [x, y] = LL(lon, lat); return { x: round(x), y: round(y) }; };
const HAND_DRAWN = 5; // rivers drawn by hand at the end of RIV
const natural = RIV.slice(0, -HAND_DRAWN).map(([shape, width], i) => ({ name: G.riv[i].n ?? '', width, lines: lines(shape.d) }));
const drawn = RIV.slice(-HAND_DRAWN);

// People per province for the game, not historical figures: 30,000 at the seat of a lord, less by terrain.
const DELTA = ['Cửu Chân', 'Đại Hoàng', 'Chu Diên', 'Hải Thanh', 'An Biên', 'Quốc Oai', 'Hồng Châu', 'Nam Sách', 'Vũ Ninh', 'Cổ Loa', 'Đằng Châu'];
const MIDLAND = ['Nông Cống', 'Thọ Xuân', 'Trường Yên', 'Thạch Thành', 'Ba Vì', 'Tam Dương', 'Vũ Nhai', 'Hoan Châu', 'Diễn Châu', 'Phúc Lộc', 'Vân Đồn', 'Hải Đông', 'Đường Lâm'];
const peopleOf = (p, seat) => (seat ? 30000 : DELTA.includes(p.n) ? 20000 : MIDLAND.includes(p.n) ? 10000 : 5000);
// The kind of land follows the people of the campaign after the chronicles, for there is one map and two campaigns. A classification for the game.
const terrainOf = (p) => ({ 5000: 'mountain', 10000: 'hills' })[peopleOf(p, p.s2)] ?? 'plain';
manifest('maps', 'bac-bo', 'Bắc Bộ và Bắc Trung Bộ');
json('maps/bac-bo/map.json', {
  unitKm: 0.5545,
  home: [...LL(105, 21.5), ...LL(107.05, 19.75)].map((n) => round(n)),
  bounds: [-500, -150, 1650, 3150],
  zoom: { max: 36, names: 1.15, mid: 2, near: 3.4, close: 8.5 },
  provinces: G.prov.map((p, i) => ({ id: provinceId[i], name: p.n, modern: p.nay, px: i + 1, x: p.x, y: p.y, terrain: terrainOf(p) })),
  links: G.adj.map(([a, b, border]) => ({ a: provinceId[a], b: provinceId[b], border })),
  seas: SEAS.map(([px, id, name, , [x, y]]) => ({ id, name, px, x, y })),
  seaLinks,
  regions: [
    { id: 'dai-ly', code: 2, name: 'Đại Lý', ...at(103.1, 22.75) },
    { id: 'nam-han', code: 3, name: 'Nam Hán', ...at(107.6, 22.7) },
    { id: 'chiem-thanh', code: 4, name: 'Chiêm Thành', ...at(108.1, 14.9) },
  ],
  tiles: [baseTile, provinceTile, seaTile],
  rivers: [...natural, { name: 'Vẽ tay', width: 1.5, lines: drawn.flatMap(([shape]) => lines(shape.d)) }],
  mountains: G.mt.map(([x, y, size]) => [x, y, 5 + size]),
  labels: [
    { text: 'Chân Lạp', ...at(104.6, 12.6), kind: 'land' },
    { text: 'Vịnh Bắc Bộ', ...at(107.15, 19.5), kind: 'sea' },
    { text: 'Biển Đông', ...at(110.6, 14), kind: 'sea', maxZoom: 0.7 },
  ],
});
write('maps/bac-bo/outlines.json', `{\n${Object.entries(outlines).map(([id, rings]) => `  ${JSON.stringify(id)}: ${JSON.stringify(rings)}`).join(',\n')}\n}\n`);

// ---------- Units and rules ----------
const eraId = ['do-da', 'do-dong', 'do-sat', 'the-ky-10', 'thuoc-sung', 'can-dai'];
// The mockup's archers are part of the infantry now and its ships are left out until the sea matters.
const [foot, , fast, engines, , flying] = ROWS.map(([, eras]) => eras);
const CLASSES = [
  ['chinh-quy', 'Quân chính quy', foot], ['quan-dan', 'Quân dân', levies], ['co-dong', 'Cơ động', fast], ['cong-pha', 'Công thành', engines], ['tren-khong', 'Trên không', flying],
];
const classId = CLASSES.map(([id]) => id);
manifest('units', 'sau-thoi-ky', 'Sáu thời kỳ');
json('units/sau-thoi-ky/units.json', {
  eras: ERA.map((name, i) => ({ id: eraId[i], name })),
  classes: CLASSES.map(([id, name, eras]) => ({ id, name, eras: Object.fromEntries(eras.flatMap((unit, e) => (unit ? [[eraId[e], unit[0]]] : []))) })),
});
/** Buildings whose effect differs from the mockup's. */
const NOTES = {
  thanh: '+20% thuế, dân tăng thêm 0,25% mỗi lượt, gấp đôi dân binh giữ tỉnh', cho: '+30% thuế, dân tăng thêm 0,15% mỗi lượt', ruong: 'Dân tăng thêm 0,5% mỗi lượt', ren: 'Cho tuyển máy công thành',
  hao: '+12% phòng thủ, biên giới thành hào', trai: 'Tuyển ra quân chính quy, giá tuyển và lương rẻ hơn 25%', ngua: 'Cho tuyển kỵ binh, +20% sức công của kỵ binh xuất phát từ đây',
  thap: '+5% phòng thủ, thấy quân sau tường thành ở tỉnh giáp ranh',
};
/** The mockup has no place for the wounded. */
const MEDIC = ['y', 'Quân y', 'Mỗi lượt hồi 40% số quân mất khi đánh nhau, thay vì 20%; dân tăng thêm 0,1% mỗi lượt'];
const MEDIC_PATH = 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16zM12 8v8M8 12h8';
const PORT = ['cang', 'Cảng', '+100 tiền mỗi lượt, cho quân xuống biển'];
/** In the mockup the town and its walls are one building. */
/** The picture the user chose for the wall: a stretch of brickwork with battlements. */
const WALL_ART = '<path d="M2 58V14H13V23H21V14H32V23H32V14H43V23H51V14H62V58Z" fill="#CLOTH"/><path d="M6 34H58M6 46H58M20 34V46M44 34V46M32 46V56M10 46V56M54 46V56M32 24V34" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>';
const WALL = ['tuong', 'Tường', '+25% phòng thủ khi còn đủ máu, che quân bên trong, sửa được'];
/** Buildings of the mockup that the game no longer has. */
const RETIRED = ['kho', 'ben'];
const SCHOOL = ['truong', 'Trường học', 'Dân tăng thêm 0,2% mỗi lượt'];
const SCHOOL_ART = '<path d="M31 1H35V18H31Z" fill="#CLOTH"/><path d="M35 2H52L47 7.500L52 13H35Z" fill="#CLOTH"/><path d="M1 33L33 15L63 33V38H1Z" fill="#CLOTH"/><path d="M6 41H58V61H6Z" fill="#CLOTH"/><path d="M12 46H21V54H12ZM43 46H52V54H43ZM27 46H37V61H27Z" fill="#fff"/>';
/** What stands inside of the walls gets its place there in this order. */
const ORDER = ['thanh', 'tuong', 'hao', 'trai', 'cho', 'truong', 'ngua', 'y', 'ren', 'thap', 'ruong', 'bay', 'phao', 'cang'];
const OUTSIDE = ['tuong', 'hao', 'ruong', 'bay', 'phao', 'cang'];
/** Other names in modern times. */
const MODERN = { ngua: 'Bãi xe cơ giới', ren: 'Nhà máy', y: 'Bệnh viện', thap: 'Trạm ra-đa', tuong: 'Lô cốt', hao: 'Giao thông hào' };
const BUILDINGS = [...BLD.filter(([id]) => !RETIRED.includes(id)).flatMap(([id, name, note]) => (id === 'thanh' ? [[id, 'Thành', note], WALL] : [[id, name, note]])), MEDIC, PORT, SCHOOL].sort(([a], [b]) => ORDER.indexOf(a) - ORDER.indexOf(b));
json('units/sau-thoi-ky/buildings.json', {
  buildings: BUILDINGS.map(([id, name, note]) => ({
    id, name, note: NOTES[id] ?? note, showAt: id === 'thanh' ? 'mid' : 'near', ...(OUTSIDE.includes(id) ? { inside: false } : {}), ...(MODERN[id] ? { names: { 'can-dai': MODERN[id] } } : {}),
  })),
  retired: RETIRED,
});

const PACE = [1, 1, 2, 1, 2];
manifest('rules', 'co-ban', 'Luật cơ bản');
const [regular, levy, cavalry, siege, air] = classId;
const perClass = (values) => Object.fromEntries(classId.map((id, i) => [id, values[i]]));
// [class, eras behind, share]
const MIXES = [
  [[regular, 0, 0.6], [levy, 0, 0.26], [cavalry, 0, 0.14]],
  [[regular, 0, 0.65], [levy, 0, 0.35]],
  [[regular, 0, 0.35], [levy, 0, 0.65]],
  [[regular, 0, 0.45], [levy, 0, 0.4], [cavalry, 0, 0.15]],
];
json('rules/co-ban/balance.json', {
  marchSpeed: perClass(PACE),
  jointAttackBonus: [0, 0, 0.05, 0.15, 0.25, 0.35],
  attack: { [regular]: 1.1, [levy]: 0.7, [cavalry]: 1.25, [siege]: 0, [air]: 1.3 },
  defence: { [regular]: 1.3, [levy]: 0.9, [cavalry]: 0.8, [siege]: 0, [air]: 1 },
  buildings: { citadel: 'thanh', wall: 'tuong', moat: 'hao', barracks: 'trai', stable: 'ngua', forge: 'ren', tower: 'thap', medic: 'y', port: 'cang', farm: 'ruong' },
  siegeClass: siege, regularClass: regular, levyClass: levy, cavalryClass: cavalry,
  combat: {
    eraLagPenalty: 0.12, stableBonus: 0.2, wallBonus: 0.25, moatBonus: 0.12, towerBonus: 0.05, defendStance: 1.25, attackStance: 0.7, militia: 1000, openMilitia: 500, capitalMilitia: 2000,
    luck: 0.12, jointMinMen: 1000, minMen: 300, breakUpMen: 20, captureMen: 21, wallDamageMin: 6, wallDamageMax: 60, wallDamagePerMan: 0.0035, menPerEngine: 500, bombardDamage: 5, bombardMax: 45, bombardRange: 2, closeWinBonus: 1, wallRepair: 25, shellMen: 0.0015, shellMilitia: 0.005, militiaRecovery: 0.1,
  },
  supply: {
    cutOffFirst: 0.04, cutOffStep: 0.02, cutOffMax: 0.12, surroundedPerProvince: 0.03, surroundedMax: 0.12, totalMax: 0.2,
  },
  peace: {
    capitalBase: 10, provinceBase: 2, perBuilding: 1, maxBuildings: 4, menPerPoint: 1000, capitalProgress: 0.5, demandAt: 0.8, normalPriceUpTo: 50,
    truceTurns: 35, ceasefireMin: 0.05, ceasefireMax: 0.95, ceasefireRetry: 3, chancePerPoint: 0.03, wearyAfter: 10, wearyPerTurn: 0.03,
  },
  difficulty: {
    easy: { garrison: 200, chieftainMen: 1000, power: 0.9 }, normal: { garrison: 600, chieftainMen: 1500, power: 1 },
    hard: { garrison: 1500, chieftainMen: 2500, power: 1.15 }, extreme: { garrison: 2500, chieftainMen: 3500, power: 1.25 },
  },
  chieftains: { minProvinces: 2, maxProvinces: 4, share: 0.6 },
  start: {
    capitalMen: 5000, otherMen: 3000, playerCorps: 3, largeCorps: 2, smallCorps: 1, largeFrom: 3,
    mixes: MIXES.map((mix) => mix.map(([id, lag, share]) => ({ class: id, lag, share }))),
  },
  raise: { share: 0.5, foreignShare: 0.5, cavalryShare: 0.6, baseCorps: 3, provincesPerCorps: 3 },
  recovery: { perTurn: 0.2, medicPerTurn: 0.4, limit: 0.8 },
  cultureMix: 0.2,
  ranks: [{ name: 'Sĩ', wins: 2, bonus: 0.03 }, { name: 'Úy', wins: 5, bonus: 0.06 }, { name: 'Tá', wins: 10, bonus: 0.09 }, { name: 'Tướng', wins: 15, bonus: 0.12 }],
  construction: {
    thanh: { price: 2000, turns: 4, needs: null, tax: 0.2, growth: 0.0025 },
    tuong: { price: 1000, turns: 3, needs: 'thanh', tax: 0, growth: 0 },
    cho: { price: 1200, turns: 2, needs: null, tax: 0.3, growth: 0.0015 },
    truong: { price: 1000, turns: 2, needs: null, tax: 0, growth: 0.002 },
    ruong: { price: 800, turns: 2, needs: null, tax: 0, growth: 0.005 },
    trai: { price: 800, turns: 2, needs: null, tax: 0, growth: 0 },
    ngua: { price: 1000, turns: 2, needs: null, tax: 0, growth: 0 },
    ren: { price: 1200, turns: 2, needs: null, tax: 0, growth: 0 },
    hao: { price: 500, turns: 2, needs: null, tax: 0, growth: 0 },
    thap: { price: 300, turns: 1, needs: null, tax: 0, growth: 0 },
    y: { price: 600, turns: 1, needs: null, tax: 0, growth: 0.001 },
    // `money` comes every turn whatever the taxes are, and `coast` keeps it at the sea.
    cang: { price: 1500, turns: 3, needs: null, tax: 0, growth: 0, money: 100, coast: true },
  },
  economy: {
    startMoney: 1500, taxPerThousand: 6.5, taxTurns: 5, tradePerFriend: 0.05, tradeMax: 0.2, growth: { plain: 0.005, hills: 0.004, mountain: 0.0025 }, desertion: 0.1, inflationAtWar: 1.5, inflationRate: 0.1, debtTurns: 5, campWage: 0.75, campPrice: 0.75, enginePrice: 120, moneyPerPoint: 300, seaWage: 2,
    // Engines are no soldiers: the infantry that works them is paid.
    wages: { [regular]: 35, [levy]: 25, [cavalry]: 60, [siege]: 0, [air]: 60 },
    prices: { [regular]: 150, [levy]: 150, [cavalry]: 300, [siege]: 0, [air]: 300 },
  },
  taxLevels: { low: { rate: 0.7, stability: 5 }, normal: { rate: 1, stability: 2 }, high: { rate: 1.3, stability: -2 }, extreme: { rate: 1.6, stability: -5 } },
  stability: { riotAt: 50, guardMen: 1000, guard: 4, foreign: -3, assimilating: -1, warnTurns: 5, rebelShare: 0.15, rebelMin: 500, rebelMoney: 500, bankrupt: -15, ceded: 80, fought: 65, stormed: 50 },
  assimilation: { turns: 30, minShare: 0.2, costPerThousand: 5 },
  buildable: ['thanh', 'tuong', 'cho', 'truong', 'ruong', 'trai', 'ngua', 'ren', 'hao', 'thap', 'y', 'cang'],
  buildableOccupied: ['hao', 'thap'],
  maxAllies: 5,
  relations: {
    start: 10, friend: 30, ally: 60, hatred: -60, driftTurns: 5, effortTurns: 30, maxEfforts: 2, improve: 2, provoke: -5,
    warTarget: -50, warFriends: -20, warHaters: 15, unjustWar: -10, landTaken: -20,
    allianceTurns: 35, allianceKept: 10, allianceBroken: -40, allianceBrokenOthers: -10, breakTruce: 5, allianceRetry: 5, renewBase: 0.5, renewPerPoint: 0.005, renewAsk: 0.5,
  },
  alliance: {
    base: 0.4, perPoint: 0.01, sameCulture: 0.2, otherCulture: -0.2, commonEnemy: 0.2, warOnFriend: -0.3, alliedWithHated: -0.3, weak: -0.15, weakBelow: 0.5,
    min: 0.05, max: 0.95,
  },
  vassals: {
    chanceFactor: 2, chanceMin: 0.05, chanceMax: 0.95, retry: 5, peaceShare: 0.5, tribute: 0.2, restlessTurns: 7,
    annexTurns: 5, annexAt: 60, annexPerPoint: 300, annexIncomeShare: 0.4,
    annexIncomeTurns: 8, allyTurns: 5, strengthAt: 0.8, serveTurns: 5, warnAgain: 2, agreeBase: 0.5, agreePerPoint: 0.01, agreeMax: 0.9,
  },
  // Votes on joining another country, in percent.
  vote: {
    base: 50, perOpinion: 0.5, culture: 15, religion: 10, stabilityFrom: 75, perStability: 0.4, peoplePerPoint: 3000, peopleMax: 15, capital: 15, passAt: 50,
    step: 10, stepPrice: 0.1, stepMost: 3, maxAdded: 20, spareTurns: 5, maxWishes: 3, warnTurns: 3,
  },
  // Whether an ally joins a war when it is called.
  calls: {
    base: 0.5, perPoint: 0.01, attacked: 0.2, hatesThem: 0.2, friendOfThem: -0.4, unjust: -0.15, busy: -0.2, outmatched: -0.2, min: 0.05, max: 0.95,
    refused: -15, retry: 5, joined: -20,
  },
  // How the side of a war votes on peace.
  council: {
    base: 0.6, goodShare: 0.25, goodFrom: 0.5, nothing: -0.3, losing: 0.2, bled: 0.15, bledFrom: 0.3, hatesThem: -0.2, min: 0.05, max: 0.95,
    passAbove: 0.5, mostWeight: 0.5, splitAfter: 2, retry: 3,
  },
  // What conquests cost, and when others go to war together against a country.
  tyranny: { justWar: 5, unjustWar: 15, perLandPercent: 6, calm: 0.5, resentedAt: 50, resentment: -2, warnAt: 75, punishedAt: 100, afterPeace: 20, restrainedAt: 80, chancePerPoint: 0.06, demandAt: 0.5 },
  // Whatever a country begins with another one costs a ticket.
  tickets: { start: 2, most: 4, every: 5 },
  // A country of the player's own on empty land: provinces besides its capital, and what the capital has at least.
  founding: { extra: 2, people: 30000, buildings: ['thanh', 'tuong', 'trai', 'cho'] },
  // What the stories before a campaign give the player.
  boons: {
    treasury: { kind: 'money', value: 500 },
    taxes: { kind: 'tax', value: 0.03 },
    wages: { kind: 'wage', value: 0.04 },
    recruits: { kind: 'raise', value: 0.1 },
    port: { kind: 'build', value: 0.4, buildings: ['cang'] },
    camp: { kind: 'build', value: 0.4, buildings: ['trai'] },
    farm: { kind: 'build', value: 0.4, buildings: ['ruong'] },
    stable: { kind: 'build', value: 0.4, buildings: ['ngua'] },
    forge: { kind: 'build', value: 0.4, buildings: ['ren'] },
    market: { kind: 'build', value: 0.25, buildings: ['cho'] },
    citadel: { kind: 'build', value: 0.15, buildings: ['thanh', 'tuong'] },
    attack: { kind: 'attack', value: 0.025 },
    defence: { kind: 'defence', value: 0.04 },
    riders: { kind: 'cavalry', value: 0.1 },
    siege: { kind: 'siege', value: 0.5 },
    joint: { kind: 'joint', value: 0.05 },
    guard: { kind: 'guard', value: 500 },
    veterans: { kind: 'veteran', value: 5 },
    healing: { kind: 'recovery', value: 0.25 },
    stores: { kind: 'hunger', value: 0.3 },
    friends: { kind: 'opinion', value: 4 },
    pacts: { kind: 'pact', value: 0.1 },
    buying: { kind: 'annex', value: 0.1 },
    calm: { kind: 'stability', value: 1 },
    births: { kind: 'growth', value: 0.15 },
  },
});

// ---------- Symbols ----------
const INK = '#1b1a18';
const SYMBOLS = 'symbols/ban-do-tac-chien';
manifest('symbols', 'ban-do-tac-chien', 'Bản đồ tác chiến');
json(`${SYMBOLS}/style.json`, {
  sea: '#d7ebf3', coast: '#8fc3da', land: '#eceae3', unowned: '#f8f7f1', river: '#74b9d8', mountain: '#6b675c', ink: INK, clothColor: '#1261b5', allyColor: '#23823a', enemyColor: '#d0142c', neutralColor: '#c3c8cd',
  sizeMarks: [{ from: 0, mark: 'II' }, { from: 1000, mark: 'III' }, { from: 3000, mark: 'X' }, { from: 6000, mark: 'XX' }],
  provinceBorderPx: 0.8, factionBorderPx: 1.7,
});
const svg = (viewBox, body, size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${viewBox}">${body}</svg>\n`;
CLASSES.forEach(([id, , eras]) => eras.forEach((unit, e) => {
  if (unit) write(`${SYMBOLS}/units/${id}-${eraId[e]}.svg`, svg('-2 -5 70 70', unit[1], 280));
}));

const framed = (d) => `<rect x="6" y="6" width="88" height="88" rx="14" fill="#fff" stroke="${INK}" stroke-width="5"/><g transform="translate(14 14) scale(3)"><path d="${d}" fill="none" stroke="${INK}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></g>`;
const box = (r, fill, width) => `<rect x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}" fill="${fill}" stroke="#CLOTH" stroke-width="${width}"/>`;
const teeth = [-3, -2, -1, 0, 1, 2, 3].map((i) => round(i * 8.8)).map((t) => `M${t} -29.6v-5.6M${t} 29.6v5.6M-29.6 ${t}h-5.6M29.6 ${t}h5.6`).join('');
const FORT = `${box(40, '#e4e2da', 2.8)}${box(29.6, '#fff', 5.2)}<path d="${teeth}" stroke="#CLOTH" stroke-width="2.8"/><rect x="-6.4" y="23.2" width="12.8" height="12.8" fill="#CLOTH"/>${box(11.2, 'none', 3.2)}`;
const MOAT = `<path d="M8 65L29 40L50 60L71 40L92 61" fill="none" stroke="${INK}" stroke-width="18" stroke-linejoin="round" stroke-linecap="round"/><path d="M8 65L29 40L50 60L71 40L92 61" fill="none" stroke="#fff" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>`;
/** A white edge around a drawing that stands on the map by itself. */
const EDGE = '<filter id="h" filterUnits="userSpaceOnUse" x="0" y="0" width="64" height="64"><feMorphology in="SourceAlpha" operator="dilate" radius="2.4"/><feGaussianBlur stdDeviation=".5"/><feComponentTransfer result="a"><feFuncA type="linear" slope="3"/></feComponentTransfer><feFlood flood-color="#fff"/><feComposite in2="a" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>';
const edged = (art) => svg('0 0 64 64', `${EDGE}<g filter="url(#h)"><g transform="translate(3.2 3.2) scale(.9)">${art}</g></g>`, 256);
/** The picture the user chose for the port: an anchor. */
const PORT_ART = '<path d="M32 1A8.500 8.500 0 1 1 31.990 1ZM32 6.500A3.500 3.500 0 1 0 32.010 6.500Z" fill="#CLOTH"/><path d="M32 17V56M19 25H45" fill="none" stroke="#CLOTH" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 38C8 52 20 59 32 59S56 52 57 38" fill="none" stroke="#CLOTH" stroke-width="6.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M1 42L8 29L16 41ZM63 42L56 29L48 41Z" fill="#CLOTH"/>';
for (const [id] of BUILDINGS) {
  const image = id === 'cang' ? edged(PORT_ART) : id === 'truong' ? edged(SCHOOL_ART) : id === 'tuong' ? svg('0 0 64 64', WALL_ART, 200) : id === 'thanh' ? svg('-44 -44 88 88', FORT, 200) : svg('0 0 100 100', id === 'hao' ? MOAT : framed(id === 'y' ? MEDIC_PATH : GL[id].d), 200);
  write(`${SYMBOLS}/buildings/${id}.svg`, image);
}

// Marks for what goes on in a province, chosen by the user from docs/mockups/ky-hieu/dau-tinh.html: a hammer and a flame, with a white edge.
const MARKS = {
  work: '<g transform="rotate(-45 32 32)"><path d="M12 6H46L56 17V24H12Z" fill="#CLOTH"/><path d="M26 24H37V62H26Z" fill="#CLOTH"/></g>',
  riot: '<path d="M33 1C36 13 53 21 53 41C53 54 44 63 32 63S11 54 11 41C11 31 17 26 20 17C24 20 26 24 26 28C31 21 34 12 33 1Z" fill="#CLOTH"/><path d="M33 34C35 41 42 43 42 50C42 56 38 59 32 59S22 56 22 50C22 45 25 43 27 39C29 41 30 42 30 44C32 41 33 38 33 34Z" fill="#fff"/>',
};
for (const [id, art] of Object.entries(MARKS)) write(`${SYMBOLS}/marks/${id}.svg`, edged(art));

// ---------- Campaigns: the same map with two sets of borders ----------
const factionId = Object.fromEntries(Object.entries(LORD).map(([key, [name]]) => [key, slug(name)]));
/** Starting buildings, same rule as DEF() in the mockup's 06-rules.js, but without farms: those have to be built. */
const startingBuildings = (p, owner, seat) => {
  if (p.n === 'Bố Hải Khẩu') return ['thanh', 'tuong', 'trai', 'cho', 'cang'];
  if (p.n === 'Hoa Lư') return ['thanh', 'tuong', 'hao', 'trai', 'ren'];
  if (seat) return ['thanh', 'tuong', 'trai', 'cho', ...(owner === 'dct' ? ['hao'] : [])];
  return [];
};
/** Pale colours that no lord uses. */
const CHIEFTAINS = { name: 'Hào trưởng {province}', colors: ['#cfe3c0', '#e9d3b4', '#c9dcea', '#ecc6c6', '#d9cfe9', '#e6e2a8', '#bfe0d4', '#dccbb9'] };
const REBELS = { name: 'Nghĩa quân {province}', colors: ['#c98d6b', '#8e9f5a', '#7fa7a0', '#b98aa6', '#8a93c4', '#d08a8a', '#a89a7c', '#c9b45f'] };
const campaign = (id, name, order, ownerKey, seatKey) => {
  manifest('campaigns', id, name, { order });
  const seatOf = (key) => provinceId[G.prov.findIndex((p) => p[ownerKey] === key && p[seatKey])];
  json(`campaigns/${id}/campaign.json`, {
    map: 'bac-bo', rules: 'co-ban', units: 'sau-thoi-ky', symbols: 'ban-do-tac-chien', era: 'the-ky-10', defaultFaction: 'dinh-bo-linh', unownedName: 'Đất hoang',
    factions: Object.entries(LORD).map(([key, [lord, color]]) => ({ id: factionId[key], name: lord, color, capital: seatOf(key), culture: 'mien-xuoi' })),
    cultures: [{ id: 'mien-xuoi', name: 'Miền xuôi' }, { id: 'mien-nui', name: 'Miền núi' }],
    provinceCultures: Object.fromEntries(G.prov.map((p, i) => [provinceId[i], peopleOf(p, p[seatKey]) > 5000 ? 'mien-xuoi' : 'mien-nui'])),
    owners: Object.fromEntries(G.prov.flatMap((p, i) => (p[ownerKey] === '-' ? [] : [[provinceId[i], factionId[p[ownerKey]]]]))),
    buildings: Object.fromEntries(G.prov.map((p, i) => [provinceId[i], startingBuildings(p, p[ownerKey], p[seatKey])]).filter(([, list]) => list.length > 0)),
    population: Object.fromEntries(G.prov.map((p, i) => [provinceId[i], peopleOf(p, p[seatKey])])),
    regionColors: { 'dai-ly': '#d9b0ac', 'nam-han': '#d0d09c', 'chiem-thanh': '#efbdb0' },
    chieftains: CHIEFTAINS,
    rebels: REBELS,
    // Ten days fit both what is built and how long pacts last: see docs/HUONG_DI.md.
    calendar: { year: 966, month: 1, day: 1, daysPerTurn: 10 },
  });
};
campaign('loan-12-su-quan-su-chep', 'Loạn 12 sứ quân', 1, 'o2', 's2');
campaign('loan-12-su-quan', 'Loạn 12 sứ quân (theo lược đồ)', 2, 'o', 's1');
console.log(`Đã tạo packs/ từ mock-up: ${G.prov.length} tỉnh, ${Object.keys(LORD).length} phe.`);
