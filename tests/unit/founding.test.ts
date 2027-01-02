import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, test } from 'vitest';
import { connected, FOUNDED, joinable, landProblem, nameProblem, type NewCountry } from '../../src/core/founding.ts';
import type { World } from '../../src/core/rules.ts';
import { startGame } from '../../src/core/setup.ts';
import { FULL_WALL, type GameState } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { realWorlds, SU_CHEP } from '../helpers/realWorld.ts';
import { testGame } from '../helpers/world.ts';

const flag = { design: 'frame', emblem: 'sun', second: '#f3c64f', ink: '#fff6df' };
const country = (more: Partial<NewCountry> = {}): NewCountry => ({ name: 'Đông Hải', king: 'Lê Thành', color: '#ef8577', flag, replaces: null, land: [], ...more });
/** Two lords, "foe" at one end and "rich" with two provinces at the other, and free land between them. */
const board = () => testGame({ links: 'x-a a-b b-c c-d d-e e-y y-z', factions: { foe: 'x', rich: 'y z' }, people: { a: 4000, b: 45_000 }, buildings: { a: ['port'], y: ['market'] } }).w;
const start = (w: World, founding: NewCountry, seed = 1) => startGame(w, { player: 'foe', difficulty: 'normal', seed, founding });
const at = (w: World, id: string) => w.bundle.map.provinces.findIndex((one) => one.id === id);
const landOf = (s: GameState, faction: number) => s.owner.flatMap((owner, i) => (owner === faction + 1 ? [i] : []));

const HASHES = ['761b50010dc05b5e', 'd4022eac54ee2b7e', 'd775bc110caef3a7', 'dcb03373dce34221', '52e709dfe313819d'];

let real: World;
beforeAll(async () => { real = (await realWorlds())[SU_CHEP]!; });

describe('on empty land', () => {
  test.each([[['a']], [['b', 'a', 'c']]])('a new country holds %j and nothing else', (land) => {
    const w = board();
    const s = start(w, country({ land }));
    expect(s.player).toBe(2);
    expect(s.factions[2]).toMatchObject({ id: FOUNDED, name: 'Đông Hải', king: 'Lê Thành', color: '#ef8577', flag, kind: 'major', alive: true, capital: at(w, land[0]!), culture: 'one' });
    expect(new Set(landOf(s, 2))).toEqual(new Set(land.map((id) => at(w, id))));
    expect(s.history.first).toEqual(s.owner);
    expect(s.corps.some(({ faction }) => faction === 2)).toBe(true);
    expect(w.bundle.campaign.factions.map(({ id }) => id)).toEqual(['foe', 'rich']);
  });

  test('only the capital is given people and buildings', () => {
    const w = board();
    const s = start(w, country({ land: ['a', 'b'] }));
    const [a, b] = [at(w, 'a'), at(w, 'b')];
    expect([s.people[a], s.peak[a], s.people[b], s.peak[b]]).toEqual([30_000, 30_000, 45_000, 45_000]);
    expect(s.buildings[a]).toEqual(['port', 'city', 'wall', 'barracks', 'market']);
    expect([s.buildings[b], s.wall[a], s.wall[b]]).toEqual([[], FULL_WALL, 0]);
    // Whoever has more keeps them.
    expect(start(w, country({ land: ['b'] })).people[b]).toBe(45_000);
  });

  test('it stands after the lords and before the chieftains, who never take the chosen land', () => {
    const land = ['an-bien', 'hai-dong', 'van-don'].filter((id) => !real.bundle.campaign.owners[id]);
    const lords = real.bundle.campaign.factions.length;
    for (let seed = 0; seed < 100; seed++) {
      const s = start(real, country({ land }), seed);
      expect(s.factions.map(({ id }) => id).indexOf(FOUNDED)).toBe(lords);
      expect(s.factions.slice(lords + 1).every(({ kind }) => kind === 'chieftain')).toBe(true);
      expect(landOf(s, lords)).toHaveLength(land.length);
    }
  });
});

describe('in place of a lord', () => {
  test('it takes over everything but the name', () => {
    const w = board();
    const before = structuredClone(w.bundle.campaign);
    const [old, s] = [startGame(w, { player: 'rich', difficulty: 'normal', seed: 3 }), start(w, country({ replaces: 'rich' }), 3)];
    expect(s.player).toBe(1);
    expect(s.factions.map(({ id }) => id)).toEqual(old.factions.map(({ id }) => (id === 'rich' ? FOUNDED : id)));
    const { id: _id, name: _name, color: _color, ...rest } = old.factions[1]!;
    expect(s.factions[1]).toEqual({ ...rest, id: FOUNDED, name: 'Đông Hải', color: '#ef8577', king: 'Lê Thành', flag });
    expect({ ...s, factions: [] }).toEqual({ ...old, factions: [] });
    expect(w.bundle.campaign).toEqual(before);
  });

  test('in place of the default lord the player is still the new country, and the game goes on', () => {
    let s = start(real, country({ replaces: real.bundle.campaign.defaultFaction }));
    expect(s.factions[s.player]?.id).toBe(FOUNDED);
    for (let turn = 0; turn < 30 && !s.outcome; turn++) s = runTurn(real, s).state;
    expect(s.turn).toBeGreaterThan(1);
    expect(s.factions[s.player]?.id).toBe(FOUNDED);
  });
});

test('bad land is refused', () => {
  const w = board();
  const bad: [Partial<NewCountry>, ReturnType<typeof landProblem>][] = [
    [{}, 'none'], [{ land: ['a', 'x'] }, 'owned'], [{ land: ['a', 'c'] }, 'apart'], [{ land: ['a', 'b', 'c', 'd'] }, 'many'],
    [{ land: ['nowhere'] }, 'unknown'], [{ land: ['a', 'a'] }, 'unknown'], [{ replaces: 'nobody' }, 'unknown'], [{ replaces: 'foe', land: ['a'] }, 'owned'],
  ];
  for (const [more, problem] of bad) {
    expect([more, landProblem(w, country(more))]).toEqual([more, problem]);
    expect(() => start(w, country(more))).toThrow();
  }
  // Whoever has no land cannot be replaced.
  w.bundle.campaign.owners = { x: 'foe' };
  expect(landProblem(w, { replaces: 'rich', land: [] })).toBe('unknown');
  expect([landProblem(w, { replaces: 'foe', land: [] }), landProblem(w, { replaces: null, land: ['b', 'a', 'c'] })]).toEqual([null, null]);
});

test('land that may be added, and land that falls off', () => {
  const w = board();
  expect([joinable(w, ['b']), joinable(w, ['b', 'a']), joinable(w, ['b', 'a', 'c']), joinable(w, [])]).toEqual([['a', 'c'], ['c'], [], []]);
  expect([connected(w, ['a', 'c']), connected(w, ['b', 'a', 'c']), connected(w, ['a', 'c', 'b']), connected(w, [])]).toEqual([['a'], ['b', 'a', 'c'], ['a', 'b', 'c'], []]);
});

test('names that cannot be used', () => {
  const w = board();
  w.bundle.campaign.factions[1]!.name = 'Trần Lãm';
  expect([nameProblem(w, '', null), nameProblem(w, '   ', null)]).toEqual(['empty', 'empty']);
  expect([nameProblem(w, 'x'.repeat(24), null), nameProblem(w, 'x'.repeat(25), null)]).toEqual([null, 'long']);
  // Letters are counted as they are read, not as they are written.
  expect(nameProblem(w, 'ế'.repeat(24).normalize('NFD'), null)).toBeNull();
  for (const name of ['Trần Lãm', 'trần lãm', '  Trần   LÃM ', 'Trần Lãm'.normalize('NFD')]) expect([name, nameProblem(w, name, null)]).toEqual([name, 'taken']);
  expect(nameProblem(w, 'Trần Lãm', 'rich')).toBeNull();
});

test('the name is kept tidy', () => {
  const s = start(board(), country({ land: ['a'], name: '  Đông   Hải '.normalize('NFD'), king: ' <b>&  ' }));
  expect([s.factions[2]?.name, s.factions[2]?.king]).toEqual(['Đông Hải', '<b>&']);
});

test('without founding nothing changes', () => {
  // Worked out before countries could be founded.
  const hashOf = (seed: number) => {
    // What came later is left out.
    const { scars: _scars, ...state } = startGame(real, { player: 'dinh-bo-linh', difficulty: 'normal', seed });
    return createHash('sha256').update(JSON.stringify({ ...state, factions: state.factions.map(({ tyranny: _tyranny, ...rest }) => rest) })).digest('hex').slice(0, 16);
  };
  expect([1, 2, 3, 4, 5].map(hashOf)).toEqual(HASHES);
});
