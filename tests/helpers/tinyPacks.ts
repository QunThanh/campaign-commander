import { gzipSync } from 'node:zlib';
import type { PackSource } from '../../src/core/packs/source.ts';
import { tinyBalance } from './tinyBalance.ts';

export type Files = Record<string, string | Uint8Array>;
type Json = Record<string, unknown>;

export const raster = (cols: number, rows: number, at: (col: number, row: number) => number): Uint8Array => {
  const data = new Uint16Array(cols * rows);
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) data[row * cols + col] = at(col, row);
  return new Uint8Array(gzipSync(new Uint8Array(data.buffer)));
};

const square = (x: number, y: number) => [[[x, y], [x + 10, y], [x + 10, y + 10], [x, y + 10]]];
const svg = (fill: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect width="100" height="100" fill="${fill}"/></svg>`;
const style = (sea: string): Json => ({
  sea, coast: '#8fc3da', land: '#eceae3', unowned: '#f8f7f1', river: '#74b9d8', mountain: '#6b675c', ink: '#1b1a18', clothColor: '#1261b5', allyColor: '#23823a', enemyColor: '#d0142c',
  neutralColor: '#c3c8cd', sizeMarks: [{ from: 0, mark: 'II' }, { from: 1000, mark: 'III' }, { from: 3000, mark: 'X' }, { from: 6000, mark: 'XX' }],
  provinceBorderPx: 0.8, factionBorderPx: 1.7,
});

/** Four 10x10 provinces in a 2x2 square, split over two raster tiles side by side. */
export function tinyPacks(): Files {
  const json: Record<string, unknown> = {
    'maps/ti-hon/pack.json': { id: 'ti-hon', type: 'maps', name: 'Tí hon', format: 1 },
    'maps/ti-hon/map.json': {
      unitKm: 1, home: [0, 0, 20, 20], bounds: [-5, -5, 25, 25], zoom: { max: 120, mid: 30, near: 60 },
      provinces: [
        { id: 'a', name: 'Tỉnh A', modern: 'nay A', px: 1, x: 5, y: 5 },
        { id: 'b', name: 'Tỉnh B', modern: 'nay B', px: 2, x: 15, y: 5 },
        { id: 'c', name: 'Tỉnh C', modern: 'nay C', px: 3, x: 5, y: 15 },
        { id: 'd', name: 'Tỉnh D', modern: 'nay D', px: 4, x: 15, y: 15 },
      ],
      links: [{ a: 'a', b: 'b', border: [[10, 0], [10, 10]] }, { a: 'a', b: 'c', border: [[0, 10], [10, 10]] }, { a: 'c', b: 'd', border: [[10, 10], [10, 20]] }],
      regions: [{ id: 'ngoai', code: 2, name: 'Ngoài', x: 23, y: 10 }],
      tiles: [
        { layer: 'base', file: 'base-0.u16.gz', x: -5, y: -5, w: 30, h: 30, cols: 30, rows: 30 },
        { layer: 'provinces', file: 'provinces-0.u16.gz', x: 0, y: 0, w: 10, h: 20, cols: 10, rows: 20 },
        { layer: 'provinces', file: 'provinces-1.u16.gz', x: 10, y: 0, w: 10, h: 20, cols: 10, rows: 20 },
      ],
      rivers: [], mountains: [], labels: [],
    },
    'maps/ti-hon/outlines.json': { a: square(0, 0), b: square(10, 0), c: square(0, 10), d: square(10, 10) },
    'rules/co-ban/pack.json': { id: 'co-ban', type: 'rules', name: 'Gốc', format: 1 },
    'rules/co-ban/balance.json': tinyBalance,
    'rules/ke-thua/pack.json': { id: 'ke-thua', type: 'rules', name: 'Kế thừa', format: 1, extends: 'co-ban' },
    'rules/ke-thua/balance.json': { jointAttackBonus: [0, 0, 0.2] },
    'units/it/pack.json': { id: 'it', type: 'units', name: 'Ít', format: 1 },
    'units/it/units.json': { eras: [{ id: 'xua', name: 'Xưa' }], classes: [{ id: 'linh', name: 'Lính', eras: { xua: 'Lính giáo' } }] },
    'units/it/buildings.json': { buildings: [{ id: 'thanh', name: 'Thành', note: 'giữ đất', showAt: 'mid' }, { id: 'trai', name: 'Trại', note: 'tuyển quân', showAt: 'near' }] },
    'symbols/kieu-mot/pack.json': { id: 'kieu-mot', type: 'symbols', name: 'Kiểu một', format: 1 },
    'symbols/kieu-mot/style.json': style('#d7ebf3'),
    'symbols/kieu-hai/pack.json': { id: 'kieu-hai', type: 'symbols', name: 'Kiểu hai', format: 1 },
    'symbols/kieu-hai/style.json': style('#334455'),
    'campaigns/thu/pack.json': { id: 'thu', type: 'campaigns', name: 'Chiến dịch thử', format: 1, order: 1 },
    'campaigns/thu/campaign.json': {
      map: 'ti-hon', rules: 'ke-thua', units: 'it', symbols: 'kieu-mot', era: 'xua', defaultFaction: 'do',
      factions: [{ id: 'do', name: 'Phe Đỏ', color: '#cc2200', capital: 'a' }, { id: 'xanh', name: 'Phe Xanh', color: '#2255cc', capital: 'd' }],
      owners: { a: 'do', b: 'do', d: 'xanh' }, buildings: { a: ['thanh'], d: ['thanh', 'trai'] }, population: { a: 30000, b: 10000, c: 5000, d: 30000 }, regionColors: { ngoai: '#d9b0ac' },
    },
  };
  const files: Files = Object.fromEntries(Object.entries(json).map(([path, value]) => [path, JSON.stringify(value)]));
  const inside = (v: number) => v >= 5 && v < 25;
  files['maps/ti-hon/base-0.u16.gz'] = raster(30, 30, (c, r) => (inside(c) && inside(r) ? 1 : c >= 27 ? 2 : 0));
  files['maps/ti-hon/provinces-0.u16.gz'] = raster(10, 20, (_, r) => (r < 10 ? 1 : 3));
  files['maps/ti-hon/provinces-1.u16.gz'] = raster(10, 20, (_, r) => (r < 10 ? 2 : 4));
  for (const id of ['thanh', 'trai']) {
    files[`symbols/kieu-mot/buildings/${id}.svg`] = svg('#CLOTH');
    files[`symbols/kieu-hai/buildings/${id}.svg`] = svg('#00aa00');
  }
  files['symbols/kieu-mot/units/linh-xua.svg'] = svg('#CLOTH');
  files['symbols/kieu-hai/units/linh-xua.svg'] = svg('#00aa00');
  return files;
}

/** Returns a copy of the files with one JSON document changed. */
export function editJson(files: Files, path: string, change: (value: any) => void): Files {
  const value = JSON.parse(String(files[path]));
  change(value);
  return { ...files, [path]: JSON.stringify(value) };
}

export function memorySource(files: Files): PackSource {
  return {
    list: async (dir) => {
      const prefix = dir ? `${dir}/` : '';
      const names = Object.keys(files).filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length).split('/')[0] ?? '');
      return [...new Set(names)];
    },
    readText: async (path) => {
      const file = files[path];
      if (file === undefined) return null;
      return typeof file === 'string' ? file : new TextDecoder().decode(file);
    },
    readBytes: async (path) => {
      const file = files[path];
      if (file === undefined) return null;
      return typeof file === 'string' ? new TextEncoder().encode(file) : file;
    },
  };
}
