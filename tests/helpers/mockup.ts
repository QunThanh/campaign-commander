import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import type { GameState } from '../../src/core/state.ts';

/** Our classes and the closest row of the mockup, which is only asked about routes, sight and supply. */
const CLASS_ROWS: Record<string, number> = { 'chinh-quy': 0, 'quan-dan': 0, 'co-dong': 2, 'cong-pha': 3, 'tren-khong': 5 };
/** Mockup faction keys in the order of the campaign's factions. */
export const LORDS = ['dbl', 'nxx', 'tl', 'pbh', 'dct', 'ns', 'ld', 'lk', 'ntt', 'nnk', 'nk', 'kch', 'kt'];

export interface MockCorps { id: number; o: string; no: number; at: number; prev?: number; iso?: number; u: { r: number; d: number; n: number }[]; ord: { t: string; to?: number } | null }
export interface MockGame { you: string; turn: number; own: string[]; built: string[][]; war: string[]; ally: string[]; corps: MockCorps[]; hp: Record<number, number>; over?: string }
export interface Mockup {
  PR: { n: string; i: number; x: number; y: number }[];
  setGame(game: MockGame): void;
  newGame(you: string): MockGame;
  resolve(): void;
  path(c: MockCorps, to: number): number[] | null;
  reach(c: MockCorps): { D: Record<number, number> };
  defPow(i: number): number;
  cAtk(c: MockCorps, i: number): number;
  cDef(c: MockCorps): number;
  atkPow(attackers: MockCorps[], i: number): number;
  joint(attackers: MockCorps[], i: number): { b: number };
  strain(c: MockCorps): { iso: boolean; sg: boolean; p: number } | null;
  seen(i: number): boolean;
  speed(c: MockCorps): number;
}

/** Loads the rules of the browser mockup. `version` picks the borders: "o" from the sketch map, "o2" from the chronicles. */
export function mockup(version: 'o' | 'o2'): Mockup {
  const read = (file: string) => readFileSync(`tools/mockup/${file}`, 'utf8');
  const scripts = ['data/map.js', ...['00-core', '01-units', '03-symbols', '05-map-data', '06-rules'].map((name) => `src/js/${name}.js`)].map(read);
  scripts.splice(-1, 0, 'let era=3;');
  const context = vm.createContext({
    matchMedia: () => ({ matches: false }),
    localStorage: { getItem: (key: string) => (key === 'sq-ver' ? JSON.stringify(version) : null), setItem: () => {} },
    document: { getElementById: () => null },
    Path2D: class {},
  });
  const names = 'PR,newGame,resolve,path,reach,defPow,cAtk,cDef,atkPow,joint,strain,seen,speed';
  return vm.runInContext(`${scripts.join('\n;\n')}\n;({${names},setGame:(next)=>{g=next}})`, context) as Mockup;
}

/** Copies one of our positions into the mockup. Province indexes are the same because the importer keeps the order. */
export function toMockup(mock: Mockup, s: GameState): MockGame {
  const nameOf = (faction: number) => LORDS[faction] ?? '-';
  const { player } = s;
  const enemies = s.wars.flatMap(({ sides: [a, b] }) => (a === player ? [b] : b === player ? [a] : []));
  const allies = s.alliances.flatMap(({ sides: [a, b] }) => (a === player ? [b] : b === player ? [a] : []));
  const game: MockGame = {
    ...mock.newGame(nameOf(player)),
    own: s.owner.map((owner, i) => nameOf((s.occupier[i] || owner) - 1)),
    built: s.buildings.map((list) => [...list]),
    war: enemies.map(nameOf),
    ally: allies.map(nameOf),
    hp: Object.fromEntries(s.wall.map((hp, i) => [i, hp])),
    corps: s.corps.map((c) => {
      const { order } = c;
      return {
        id: c.id, o: nameOf(c.faction), no: c.number, at: c.at, iso: c.cutOffTurns,
        u: c.units.map((unit) => ({ r: CLASS_ROWS[unit.class] ?? 0, d: unit.lag, n: unit.men })),
        ord: order === null ? null : order.type === 'defend' ? { t: 'def' } : order.type === 'merge' ? { t: 'merge', to: order.into } : { t: order.type === 'attack' ? 'atk' : 'move', to: order.to },
      };
    }),
  };
  mock.setGame(game);
  return game;
}
