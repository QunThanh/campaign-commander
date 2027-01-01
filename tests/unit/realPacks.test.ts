import path from 'node:path';
import { beforeAll, describe, expect, test } from 'vitest';
import { fsSource } from '../../electron/packFiles.ts';
import { booksOf } from '../../src/core/economy.ts';
import { loadBundle } from '../../src/core/packs/bundle.ts';
import { loadCatalog } from '../../src/core/packs/catalog.ts';
import { startGame } from '../../src/core/setup.ts';
import { importMockup } from '../helpers/imported.ts';
import { realWorlds } from '../helpers/realWorld.ts';
import type { Bundle, Catalog, PackIssue } from '../../src/core/packs/types.ts';

const source = fsSource(importMockup());
const LUOC_DO = 'loan-12-su-quan';
const SU_CHEP = 'loan-12-su-quan-su-chep';
let catalog: Catalog;
const loaded: Record<string, { bundle: Bundle | null; issues: PackIssue[] }> = {};
const bundle = (id: string): Bundle => loaded[id]?.bundle as Bundle;

beforeAll(async () => {
  catalog = await loadCatalog(source);
  for (const id of [LUOC_DO, SU_CHEP]) loaded[id] = await loadBundle(source, catalog, id);
});

test('the packs shipped with the game have no errors', async () => {
  const live = fsSource(path.resolve('packs'));
  const found = await loadCatalog(live);
  const issues = [...found.issues];
  for (const id of found.packs.campaigns.keys()) issues.push(...(await loadBundle(live, found, id)).issues);
  expect(issues.filter((issue) => issue.level === 'error')).toEqual([]);
  expect(found.packs.campaigns.size).toBeGreaterThan(0);
});

describe('packs imported from the mockup', () => {
  test('have no issues at all', () => {
    expect(catalog.issues).toEqual([]);
    expect([...catalog.packs.campaigns.values()].map(({ manifest }) => [manifest.id, manifest.name])).toEqual([[SU_CHEP, 'Loạn 12 sứ quân'], [LUOC_DO, 'Loạn 12 sứ quân (theo lược đồ)']]);
    expect(loaded[LUOC_DO]?.issues).toEqual([]);
    expect(loaded[SU_CHEP]?.issues).toEqual([]);
  });

  test('map content matches the mockup', () => {
    const { map } = bundle(LUOC_DO);
    expect([map.provinces.length, map.links.length, map.mountains.length, map.rivers.length, map.regions.length]).toEqual([52, 126, 396, 45, 3]);
    expect(map.provinces.find((p) => p.id === 'hoa-lu')).toMatchObject({ name: 'Hoa Lư', modern: 'Ninh Bình', x: 731.5, y: 664 });
    expect(map.home.map(Math.round)).toEqual([561, 420, 945, 770]);
    expect(map.rivers.at(-1)?.lines).toHaveLength(5);
  });

  test('every centre lies in its own province, except the island seat', () => {
    const { map, rasters } = bundle(LUOC_DO);
    const { tile, data } = rasters.find((r) => r.tile.layer === 'provinces')!;
    const outside = map.provinces.filter((p) => {
      const col = Math.floor(((p.x - tile.x) / tile.w) * tile.cols);
      const row = Math.floor(((p.y - tile.y) / tile.h) * tile.rows);
      return data[row * tile.cols + col] !== p.px;
    });
    expect(outside.map((p) => p.id)).toEqual(['van-don']);
  });

  test.each([[LUOC_DO, 41, 'van-don', 'hoan-chau'], [SU_CHEP, 35, 'dang-chau', 'duong-lam']])('%s ownership', (id, owned, phamBachHo, ngoNhatKhanh) => {
    const { campaign } = bundle(id);
    const capital = (faction: string) => campaign.factions.find((f) => f.id === faction)?.capital;
    expect(Object.keys(campaign.owners)).toHaveLength(owned);
    expect(campaign.factions).toHaveLength(13);
    expect(campaign.defaultFaction).toBe('dinh-bo-linh');
    expect(capital('pham-bach-ho')).toBe(phamBachHo);
    expect(capital('ngo-nhat-khanh')).toBe(ngoNhatKhanh);
    for (const faction of campaign.factions) expect(campaign.owners[faction.capital]).toBe(faction.id);
  });

  test.each([[SU_CHEP, 17], [LUOC_DO, 11]])('%s has room for chieftains', (id, unowned) => {
    const { map, campaign } = bundle(id);
    expect(map.provinces.filter((p) => !campaign.owners[p.id])).toHaveLength(unowned);
    expect(campaign.chieftains?.name).toBe('Hào trưởng {province}');
    const colors = campaign.chieftains?.colors ?? [];
    expect(new Set(colors).size).toBe(8);
    expect(campaign.factions.filter((f) => colors.includes(f.color))).toEqual([]);
    expect(campaign.rebels?.name).toBe('Nghĩa quân {province}');
    const all = [...campaign.factions.map((f) => f.color), ...colors, ...(campaign.rebels?.colors ?? [])];
    expect([campaign.rebels?.colors.length, new Set(all).size]).toEqual([8, all.length]);
  });

  test.each([[SU_CHEP, 'dang-chau'], [LUOC_DO, 'van-don']])('%s: every province has people, most at the seats of the lords', (id, seat) => {
    const { map, campaign } = bundle(id);
    expect(Object.keys(campaign.population).sort()).toEqual(map.provinces.map((province) => province.id).sort());
    for (const { capital } of campaign.factions) expect(campaign.population[capital]).toBe(30_000);
    expect(campaign.population[seat]).toBe(30_000);
    const count = (people: number) => Object.values(campaign.population).filter((n) => n === people).length;
    expect([count(30_000), count(5000)]).toEqual([13, 17]);
    expect(campaign.population['co-loa']).toBe(20_000);
  });

  test('starting buildings follow the mockup', () => {
    const { buildings } = bundle(LUOC_DO).campaign;
    expect(buildings['hoa-lu']).toEqual(['thanh', 'tuong', 'hao', 'trai', 'ren']);
    expect(buildings['do-dong']).toEqual(['thanh', 'tuong', 'trai', 'cho', 'hao']);
    expect(buildings['chu-dien']).toBeUndefined();
    expect(buildings['co-loa']).toBeUndefined();
    // One lord begins with a port.
    for (const id of [LUOC_DO, SU_CHEP]) expect(Object.entries(bundle(id).campaign.buildings).filter(([, list]) => list.includes('cang')).map(([province]) => province)).toEqual(['bo-hai-khau']);
    // Whoever wants farms has to build them.
    for (const id of [LUOC_DO, SU_CHEP]) expect(Object.values(bundle(id).campaign.buildings).flat()).not.toContain('ruong');
  });

  test('every province has its kind of land', () => {
    const { provinces } = bundle(SU_CHEP).map;
    const count = (kind: string) => provinces.filter(({ terrain }) => terrain === kind).length;
    expect([count('mountain'), count('hills'), count('plain')]).toEqual([17, 12, 23]);
  });

  test('every unit and building has an image', async () => {
    const { units, symbolsDirs } = bundle(LUOC_DO);
    const unitImages = units.classes.flatMap((c) => Object.keys(c.eras).map((era) => `${c.id}-${era}.svg`));
    expect([units.eras.length, units.classes.length, unitImages.length, units.buildings.length]).toEqual([6, 5, 24, 14]);
    expect((await source.list(`${symbolsDirs[0]}/units`)).sort()).toEqual(unitImages.sort());
    expect((await source.list(`${symbolsDirs[0]}/buildings`)).sort()).toEqual(units.buildings.map((b) => `${b.id}.svg`).sort());
    expect(units.classes.find((c) => c.id === 'co-dong')?.eras).not.toHaveProperty('do-da');
    expect(units.buildings.filter((b) => b.showAt === 'mid').map((b) => b.id)).toEqual(['thanh']);
  });

  test('the values are the same in packs/', async () => {
    const live = fsSource(path.resolve('packs'));
    const { bundle: shipped } = await loadBundle(live, await loadCatalog(live), SU_CHEP);
    expect(shipped?.balance).toEqual(bundle(SU_CHEP).balance);
    expect(shipped?.units).toEqual(bundle(SU_CHEP).units);
    expect(shipped?.campaign.buildings).toEqual(bundle(SU_CHEP).campaign.buildings);
  });

  test('balance values', () => {
    const { balance } = bundle(LUOC_DO);
    expect(balance).toMatchObject({
      marchSpeed: { 'chinh-quy': 1, 'quan-dan': 1, 'co-dong': 2, 'cong-pha': 1, 'tren-khong': 2 },
      attack: { 'chinh-quy': 1.1, 'quan-dan': 0.7, 'co-dong': 1.25, 'cong-pha': 0 },
      defence: { 'chinh-quy': 1.3, 'quan-dan': 0.9, 'co-dong': 0.8, 'cong-pha': 0 },
      combat: { menPerEngine: 500, bombardDamage: 5, bombardMax: 45, stableBonus: 0.2, wallBonus: 0.25, moatBonus: 0.12, militia: 1000, openMilitia: 500, capitalMilitia: 2000 },
      peace: { truceTurns: 35 }, stability: { bankrupt: -15 },
      economy: {
        startMoney: 1500, taxPerThousand: 6.5, taxTurns: 5, tradePerFriend: 0.05, tradeMax: 0.2, growth: { plain: 0.005, hills: 0.004, mountain: 0.0025 }, desertion: 0.1, inflationAtWar: 1.5, inflationRate: 0.1, debtTurns: 5, campWage: 0.75, campPrice: 0.75, enginePrice: 120, moneyPerPoint: 300, seaWage: 2,
        wages: { 'quan-dan': 25, 'chinh-quy': 35, 'co-dong': 60 }, prices: { 'quan-dan': 150, 'chinh-quy': 150, 'co-dong': 300 },
      },
      taxLevels: { low: { rate: 0.7, stability: 5 }, normal: { rate: 1, stability: 2 }, high: { rate: 1.3, stability: -2 }, extreme: { rate: 1.6, stability: -5 } },
      difficulty: { easy: { power: 0.9 }, normal: { power: 1 }, hard: { power: 1.15 }, extreme: { power: 1.25 } },
      jointAttackBonus: [0, 0, 0.05, 0.15, 0.25, 0.35],
      buildings: { wall: 'tuong', moat: 'hao', barracks: 'trai', stable: 'ngua', forge: 'ren', tower: 'thap', medic: 'y', port: 'cang', farm: 'ruong' },
      raise: { share: 0.5, foreignShare: 0.5, cavalryShare: 0.6 }, recovery: { perTurn: 0.2, medicPerTurn: 0.4, limit: 0.8 }, cultureMix: 0.2,
      ranks: [{ wins: 2, bonus: 0.03 }, { wins: 5, bonus: 0.06 }, { wins: 10, bonus: 0.09 }, { wins: 15, bonus: 0.12 }],
      buildable: ['thanh', 'tuong', 'cho', 'truong', 'ruong', 'trai', 'ngua', 'ren', 'hao', 'thap', 'y', 'cang'], buildableOccupied: ['hao', 'thap'],
    });
    const { construction } = balance;
    expect(Object.fromEntries(Object.entries(construction).map(([id, { price }]) => [id, price]))).toEqual({
      thanh: 2000, tuong: 1000, cho: 1200, truong: 1000, ruong: 800, trai: 800, ngua: 1000, ren: 1200, hao: 500, thap: 300, y: 600, cang: 1500,
    });
    expect(Object.entries(construction).flatMap(([id, { needs }]) => (needs === null ? [] : [[id, needs]]))).toEqual([['tuong', 'thanh']]);
    expect(Object.fromEntries(Object.entries(construction).map(([id, { turns }]) => [id, turns]))).toEqual({
      thanh: 4, tuong: 3, cho: 2, truong: 2, ruong: 2, trai: 2, ngua: 2, ren: 2, hao: 2, thap: 1, y: 1, cang: 3,
    });
    expect([construction.thanh, construction.cho, construction.ruong, construction.y].map((one) => [one?.tax, one?.growth])).toEqual([[0.2, 0.0025], [0.3, 0.0015], [0, 0.005], [0, 0.001]]);
    expect(Object.entries(construction).flatMap(([id, { money, coast }]) => (money > 0 || coast ? [[id, money, coast]] : []))).toEqual([['cang', 100, true]]);
    expect(construction.truong).toMatchObject({ price: 1000, turns: 2, needs: null, tax: 0, growth: 0.002 });
    // A corps with engines cannot attack, so nobody starts with any.
    expect(balance.start.mixes.flat().map((part) => part.class)).not.toContain(balance.siegeClass);
    for (const mix of balance.start.mixes) expect(mix.reduce((sum, part) => sum + part.share, 0)).toBeCloseTo(1, 9);
  });
});

test('what stands outside of the walls, and the order of what stands inside', () => {
  const { buildings } = bundle(SU_CHEP).units;
  expect(buildings.filter(({ isInside }) => !isInside).map(({ id }) => id).sort()).toEqual(['bay', 'cang', 'hao', 'phao', 'ruong', 'tuong']);
  expect(buildings.filter(({ isInside }) => isInside).map(({ id }) => id)).toEqual(['thanh', 'trai', 'cho', 'truong', 'ngua', 'y', 'ren', 'thap']);
});

test('no lord loses money in the first turn at normal taxes', async () => {
  const w = (await realWorlds())[SU_CHEP]!;
  const changes = w.bundle.campaign.factions.map(({ id }) => {
    const s = startGame(w, { player: id, difficulty: 'normal', seed: 1 });
    return [id, booksOf(w, s, s.player).change] as const;
  });
  expect(changes.length).toBeGreaterThan(10);
  expect(changes.filter(([, change]) => change < 0)).toEqual([]);
});
