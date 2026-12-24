import { beforeAll, describe, expect, test } from 'vitest';
import type { World } from '../../src/core/rules.ts';
import { playableLords, startGame } from '../../src/core/setup.ts';
import { corpsAt, menOf, type Difficulty, type GameState } from '../../src/core/state.ts';
import { LORDS, mockup } from '../helpers/mockup.ts';
import { LUOC_DO, realWorlds, SU_CHEP } from '../helpers/realWorld.ts';
import { testGame } from '../helpers/world.ts';

let worlds: Record<string, World>;
const world = (id: string) => worlds[id] as World;
const start = (w: World, player = 'dinh-bo-linh', difficulty: Difficulty = 'normal', seed = 1) => startGame(w, { player, difficulty, seed });
const chieftainsOf = (s: GameState) => s.factions.flatMap((faction, i) => (faction.kind === 'chieftain' ? [{ faction, i, land: s.owner.flatMap((o, p) => (o === i + 1 ? [p] : [])) }] : []));
beforeAll(async () => { worlds = await realWorlds(); });

/** A copy whose campaign can be changed without touching the other tests. */
const structuredCloneWorld = (w: World): World => ({ ...w, bundle: { ...w.bundle, campaign: structuredClone(w.bundle.campaign) } });

describe('lords', () => {
  test('all begin with the same money, chieftains without any', () => {
    const s = start(world(SU_CHEP));
    for (const faction of s.factions) expect(faction.money).toBe(faction.kind === 'major' ? 1500 : 0);
    for (const corps of s.corps) expect(corps.homes).toEqual({ [corps.at]: menOf(corps) });
  });

  test.each([['do-canh-thac', 'dct'], ['kieu-thuan', 'kt']])('corps match the mockup when playing %s', (player, key) => {
    const w = world(SU_CHEP);
    const s = start(w, player);
    const expected = mockup('o2').newGame(key).corps;
    // The mockup places Dinh Bo Linh's corps by hand.
    for (const [i, lord] of LORDS.entries()) {
      if (lord === 'dbl') continue;
      const ours = s.corps.filter((c) => c.faction === i).map((c) => [c.number, c.at, menOf(c)]);
      expect(ours).toEqual(expected.filter((c) => c.o === lord).map((c) => [c.no, c.at, c.u.reduce((sum, u) => sum + u.n, 0)]));
    }
    expect(new Set(s.corps.map((c) => c.id)).size).toBe(s.corps.length);
    expect(s.nextCorpsId).toBeGreaterThan(Math.max(...s.corps.map((c) => c.id)));
  });

  test('the player gets up to 3 corps, large countries 2, small ones 1, the farthest provinces first', () => {
    const w = world(SU_CHEP);
    const s = start(w);
    const count = (id: string) => s.corps.filter((c) => c.faction === s.factions.findIndex((f) => f.id === id)).length;
    expect([count('dinh-bo-linh'), count('nguyen-khoan'), count('tran-lam'), count('nguyen-sieu')]).toEqual([3, 2, 1, 1]);
    const { capital } = s.factions[0]!;
    const km = s.owner.flatMap((o, p) => (o === 1 && p !== capital ? [w.graph.km(capital, p)] : [])).sort((a, b) => b - a);
    expect(s.corps.filter((c) => c.faction === 0).map((c) => w.graph.km(capital, c.at))).toEqual([0, km[0], km[1]]);
  });

  test('lords with land can be chosen, with the seat they start from', () => {
    const w = structuredCloneWorld(world(SU_CHEP));
    expect(playableLords(w)).toHaveLength(13);
    expect(playableLords(w)[0]).toMatchObject({ id: 'dinh-bo-linh', name: 'Đinh Bộ Lĩnh', color: '#f4cf52', provinces: 5 });
    const provinceName = (index: number) => w.bundle.map.provinces[index]?.name;
    expect(provinceName(playableLords(w)[0]!.capital)).toBe('Hoa Lư');
    const { owners } = w.bundle.campaign;
    owners['hoa-lu'] = 'tran-lam';
    for (const id of Object.keys(owners)) if (owners[id] === 'kieu-thuan') delete owners[id];
    const lords = playableLords(w);
    expect(lords.map(({ id }) => id)).not.toContain('kieu-thuan');
    expect(provinceName(lords[0]!.capital)).not.toBe('Hoa Lư');
    expect(lords[0]?.provinces).toBe(4);
  });

  test('an unknown player falls back to the default faction', () => {
    expect(start(world(SU_CHEP), 'nobody').player).toBe(0);
  });
});

test.each([['easy', 200, 1000], ['normal', 600, 1500], ['hard', 1500, 2500], ['extreme', 2500, 3500]] as const)('%s: unowned land and chieftains', (difficulty, garrison, men) => {
  const w = world(SU_CHEP);
  const s = start(w, 'dinh-bo-linh', difficulty);
  expect(s.difficulty).toBe(difficulty);
  s.owner.forEach((owner, p) => expect(s.garrison[p]).toBe(owner === 0 ? garrison : 0));
  expect(chieftainsOf(s).length).toBeGreaterThan(0);
  for (const { faction, i } of chieftainsOf(s)) {
    const own = s.corps.filter((c) => c.faction === i);
    expect(own.map((c) => [c.at, c.units, c.order])).toEqual([[faction.capital, [{ class: 'quan-dan', lag: 0, men }], { type: 'defend' }]]);
    expect(faction.name).toBe(`Hào trưởng ${w.bundle.map.provinces[faction.capital]?.name}`);
    expect(w.bundle.campaign.chieftains?.colors).toContain(faction.color);
    expect(s.buildings[faction.capital]).toEqual(['thanh', 'tuong', 'trai']);
    expect(s.wall[faction.capital]).toBe(100);
  }
});

test.each([LUOC_DO, SU_CHEP])('100 seeds on %s: chieftain land is connected, 2 to 4 provinces, on unowned land only', (id) => {
  const w = world(id);
  const before = JSON.stringify([w.bundle.campaign, w.bundle.map, w.bundle.balance]);
  const layouts = new Set<string>();
  for (let seed = 0; seed < 100; seed++) {
    const s = start(w, 'dinh-bo-linh', 'normal', seed);
    const chieftains = chieftainsOf(s);
    layouts.add(s.owner.join());
    expect(chieftains.length).toBeGreaterThan(0);
    for (const { faction, land } of chieftains) {
      expect(land.length).toBeGreaterThanOrEqual(2);
      expect(land.length).toBeLessThanOrEqual(4);
      expect(land).toContain(faction.capital);
      const reached = new Set([faction.capital]);
      for (const at of reached) for (const next of w.graph.neighbours[at] ?? []) if (land.includes(next)) reached.add(next);
      expect(reached.size).toBe(land.length);
    }
    w.bundle.map.provinces.forEach((province, p) => {
      const lord = w.bundle.campaign.owners[province.id];
      if (lord) expect(s.factions[(s.owner[p] ?? 0) - 1]?.id).toBe(lord);
    });
  }
  // The sketch-map borders leave only 11 unowned provinces, so layouts repeat.
  expect(layouts.size).toBeGreaterThan(20);
  expect(JSON.stringify([w.bundle.campaign, w.bundle.map, w.bundle.balance])).toBe(before);
});

test('the same seed gives the same game', () => {
  expect(start(world(SU_CHEP), 'ly-khue', 'hard', 9)).toEqual(start(world(SU_CHEP), 'ly-khue', 'hard', 9));
});

test('maps without room for chieftains start without them', () => {
  const chieftains = { name: 'Chief {province}', colors: ['#aabbcc'] };
  const full = testGame({ links: 'a-b', factions: { x: 'a', y: 'b' } }).w;
  const scattered = testGame({ links: 'a-b b-c c-d d-e', factions: { x: 'b', y: 'd' } }).w;
  const roomy = testGame({ links: 'a-b b-c c-d d-e', factions: { x: 'a' } }).w;
  for (const w of [full, scattered, roomy]) w.bundle.campaign.chieftains = chieftains;
  expect(chieftainsOf(start(full, 'x'))).toEqual([]);
  expect(chieftainsOf(start(scattered, 'x'))).toEqual([]);
  expect(chieftainsOf(start(roomy, 'x'))).toHaveLength(1);
  const seated = start(roomy, 'x');
  const { capital } = chieftainsOf(seated)[0]!.faction;
  expect([seated.buildings[capital], seated.wall[capital]]).toEqual([['city', 'wall', 'barracks'], 100]);
  roomy.bundle.campaign.chieftains = null;
  expect(chieftainsOf(start(roomy, 'x'))).toEqual([]);
});

test('a faction without land does not take part', () => {
  const { w } = testGame({ links: 'a-b b-c', factions: { x: 'a', y: 'b' } });
  delete w.bundle.campaign.owners.b;
  const s = start(w, 'y');
  expect(s.factions.map((f) => f.alive)).toEqual([true, false]);
  expect(s.player).toBe(0);
  expect(corpsAt(s, 1)).toEqual([]);
});
