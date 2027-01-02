import { describe, expect, test } from 'vitest';
import { checkPack, loadBundle } from '../../src/core/packs/bundle.ts';
import { loadCatalog } from '../../src/core/packs/catalog.ts';
import { tinyBalance } from '../helpers/tinyBalance.ts';
import { editJson, memorySource, raster, tinyPacks, type Files } from '../helpers/tinyPacks.ts';

const CAMPAIGN = 'campaigns/thu/campaign.json';
const MAP = 'maps/ti-hon/map.json';

const BALANCE = 'rules/co-ban/balance.json';

const load = async (files: Files) => {
  const source = memorySource(files);
  return loadBundle(source, await loadCatalog(source), 'thu');
};

/** Two cultures, with the given one or mix of them in province a. */
const twoCultures = (campaign: any, inA: unknown): void => {
  campaign.cultures = [{ id: 'xuoi', name: 'Xuôi' }, { id: 'nui', name: 'Núi' }];
  for (const faction of campaign.factions) faction.culture = 'xuoi';
  campaign.provinceCultures = { a: inA, b: 'xuoi', c: 'nui', d: 'xuoi' };
};

const twoReligions = (campaign: any): void => {
  campaign.religions = [{ id: 'sun', name: 'Sun' }, { id: 'moon', name: 'Moon' }];
  for (const faction of campaign.factions) faction.religion = 'sun';
  campaign.provinceReligions = { a: { sun: 0.3, moon: 0.7 }, b: 'sun', c: 'moon', d: 'sun' };
};

/** The tiny map with the sea to its right cut into two zones. */
const withSea = (files: Files, change: (map: any) => void = () => {}): Files => {
  const changed = editJson(files, MAP, (m) => {
    m.seas = [{ id: 'vung', name: 'Vũng', px: 101, x: 22, y: 5 }, { id: 'khoi', name: 'Khơi', px: 102, x: 22, y: 15 }];
    m.seaLinks = [{ a: 'b', b: 'vung', border: [] }, { a: 'vung', b: 'khoi', border: [[20, 10], [25, 10]] }];
    m.tiles.push({ layer: 'seas', file: 'seas-0.u16.gz', x: 20, y: 0, w: 5, h: 20, cols: 5, rows: 20 });
    change(m);
  });
  return { ...changed, 'maps/ti-hon/seas-0.u16.gz': raster(5, 20, (_, r) => (r < 10 ? 101 : 102)) };
};

test('loads a complete campaign without issues', async () => {
  const { bundle, issues } = await load(tinyPacks());
  expect(issues).toEqual([]);
  expect(bundle?.map.provinces.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
  expect(bundle?.rasters.map((r) => r.data.length)).toEqual([900, 200, 200]);
  expect(bundle?.units.buildings).toHaveLength(2);
  expect(bundle?.units.retired).toEqual([]);
});

test('a child pack overrides single keys of its parent', async () => {
  const { bundle } = await load(tinyPacks());
  expect(bundle?.balance).toEqual({ ...tinyBalance, jointAttackBonus: [0, 0, 0.2] });
  expect(bundle?.rulesDirs).toEqual(['rules/ke-thua', 'rules/co-ban']);
});

test('a child symbols pack looks in its own folder first, then its parent', async () => {
  let files = editJson(tinyPacks(), 'symbols/kieu-hai/pack.json', (p) => (p.extends = 'kieu-mot'));
  files = editJson(files, CAMPAIGN, (c) => (c.symbols = 'kieu-hai'));
  expect((await load(files)).bundle?.symbolsDirs).toEqual(['symbols/kieu-hai', 'symbols/kieu-mot']);
});

test('a campaign may bring flags along; a file that fits no faction is only reported', async () => {
  const flags = { 'campaigns/thu/flags/do.svg': '<svg/>', 'campaigns/thu/flags/ai-do.svg': '<svg/>', 'campaigns/thu/flags/xanh.txt': '' };
  const { bundle, issues } = await load({ ...tinyPacks(), ...flags });
  expect(bundle?.flags).toEqual({ do: 'campaigns/thu/flags/do.svg' });
  expect(issues.map(({ file, level }) => [file, level])).toEqual([['packs/campaigns/thu/flags/ai-do.svg', 'warning'], ['packs/campaigns/thu/flags/xanh.txt', 'warning']]);
  expect((await load(tinyPacks())).bundle?.flags).toEqual({});
});

test('a campaign has the flags of the one it extends, except those it replaces', async () => {
  const child = { 'campaigns/con/pack.json': JSON.stringify({ id: 'con', type: 'campaigns', name: 'Con', format: 1, extends: 'thu' }), 'campaigns/con/campaign.json': '{}' };
  const flags = { 'campaigns/thu/flags/do.svg': '', 'campaigns/thu/flags/xanh.png': '', 'campaigns/con/flags/do.png': '' };
  const source = memorySource({ ...tinyPacks(), ...child, ...flags });
  const { bundle } = await loadBundle(source, await loadCatalog(source), 'con');
  expect(bundle?.flags).toEqual({ do: 'campaigns/con/flags/do.png', xanh: 'campaigns/thu/flags/xanh.png' });
});

const cases: [string, string, string, (files: Files) => Files][] = [
  ['no colour for allies', 'style.json', 'allyColor', (f) => editJson(f, 'symbols/kieu-mot/style.json', (s) => (delete s.allyColor))],
  ['no colour for others', 'style.json', 'neutralColor', (f) => editJson(f, 'symbols/kieu-mot/style.json', (s) => (delete s.neutralColor))],
  ['a size mark that cannot be drawn', 'style.json', 'sizeMarks[0].mark', (f) => editJson(f, 'symbols/kieu-mot/style.json', (s) => (s.sizeMarks[0].mark = 'XI'))],
  ['size marks out of order', 'style.json', 'sizeMarks[1].from', (f) => editJson(f, 'symbols/kieu-mot/style.json', (s) => (s.sizeMarks[1].from = 0))],
  ['size marks that leave out small corps', 'style.json', 'sizeMarks[0].from', (f) => editJson(f, 'symbols/kieu-mot/style.json', (s) => (s.sizeMarks[0].from = 5))],
  ['a bad colour for enemies', 'style.json', 'enemyColor', (f) => editJson(f, 'symbols/kieu-mot/style.json', (s) => (s.enemyColor = 'red'))],
  ['unknown map', 'campaign.json', 'map', (f) => editJson(f, CAMPAIGN, (c) => (c.map = 'khong-co'))],
  ['names of countries closer than the middle level', 'map.json', 'zoom', (f) => editJson(f, MAP, (m) => (m.zoom.names = 31))],
  ['a close view before the near level', 'map.json', 'zoom', (f) => editJson(f, MAP, (m) => (m.zoom.close = 59))],
  ['a close view beyond the largest zoom', 'map.json', 'zoom', (f) => editJson(f, MAP, (m) => (m.zoom.close = 121))],
  ['owner of unknown province', 'campaign.json', 'owners.z', (f) => editJson(f, CAMPAIGN, (c) => (c.owners.z = 'do'))],
  ['unknown owner', 'campaign.json', 'owners.a', (f) => editJson(f, CAMPAIGN, (c) => (c.owners.a = 'khong-co'))],
  ['unknown capital', 'campaign.json', 'factions[0].capital', (f) => editJson(f, CAMPAIGN, (c) => (c.factions[0].capital = 'z'))],
  ['unknown building', 'campaign.json', 'buildings.a[0]', (f) => editJson(f, CAMPAIGN, (c) => (c.buildings.a[0] = 'khong-co'))],
  ['unknown era', 'campaign.json', 'era', (f) => editJson(f, CAMPAIGN, (c) => (c.era = 'khong-co'))],
  ['bad colour', 'campaign.json', 'factions[1].color', (f) => editJson(f, CAMPAIGN, (c) => (c.factions[1].color = 'blue'))],
  ['province without people', 'campaign.json', 'population', (f) => editJson(f, CAMPAIGN, (c) => delete c.population.c)],
  ['people of an unknown province', 'campaign.json', 'population.z', (f) => editJson(f, CAMPAIGN, (c) => (c.population.z = 10))],
  ['impossible number of people', 'campaign.json', 'population.a', (f) => editJson(f, CAMPAIGN, (c) => (c.population.a = -5))],
  ['unknown culture', 'campaign.json', 'factions[1].culture', (f) => editJson(f, CAMPAIGN, (c) => { c.cultures = [{ id: 'xuoi', name: 'Xuôi' }]; c.factions.forEach((f: any) => (f.culture = 'xuoi')); c.provinceCultures = { a: 'xuoi', b: 'xuoi', c: 'xuoi', d: 'xuoi' }; c.factions[1].culture = 'z'; })],
  ['province without a culture', 'campaign.json', 'provinceCultures', (f) => editJson(f, CAMPAIGN, (c) => { c.cultures = [{ id: 'xuoi', name: 'Xuôi' }]; c.factions.forEach((f: any) => (f.culture = 'xuoi')); c.provinceCultures = { a: 'xuoi', b: 'xuoi', c: 'xuoi', d: 'xuoi' }; delete c.provinceCultures.b; })],
  ['shares of cultures that do not add up', 'campaign.json', 'provinceCultures.a', (f) => editJson(f, CAMPAIGN, (c) => twoCultures(c, { nui: 0.3, xuoi: 0.6 }))],
  ['a country of an unknown religion', 'campaign.json', 'factions[0].religion', (f) => editJson(f, CAMPAIGN, (c) => { twoReligions(c); c.factions[0].religion = 'z'; })],
  ['an unknown religion', 'campaign.json', 'provinceReligions.a', (f) => editJson(f, CAMPAIGN, (c) => { twoReligions(c); c.provinceReligions.a = 'z'; })],
  ['a share of an unknown religion', 'campaign.json', 'provinceReligions.a.z', (f) => editJson(f, CAMPAIGN, (c) => { twoReligions(c); c.provinceReligions.a = { z: 0.5, sun: 0.5 }; })],
  ['a province without a religion', 'campaign.json', 'provinceReligions', (f) => editJson(f, CAMPAIGN, (c) => { twoReligions(c); delete c.provinceReligions.a; })],
  ['a religion of an unknown province', 'campaign.json', 'provinceReligions.z', (f) => editJson(f, CAMPAIGN, (c) => { twoReligions(c); c.provinceReligions.z = 'sun'; })],
  ['a share of an unknown culture', 'campaign.json', 'provinceCultures.a.z', (f) => editJson(f, CAMPAIGN, (c) => twoCultures(c, { z: 0.3, xuoi: 0.7 }))],
  ['missing owners', 'campaign.json', 'owners', (f) => editJson(f, CAMPAIGN, (c) => delete c.owners)],
  ['chieftain name without the province', 'campaign.json', 'chieftains.name', (f) => editJson(f, CAMPAIGN, (c) => (c.chieftains = { name: 'Hào trưởng', colors: ['#ccddee'] }))],
  ['chieftain name with the province twice', 'campaign.json', 'chieftains.name', (f) => editJson(f, CAMPAIGN, (c) => (c.chieftains = { name: '{province} {province}', colors: ['#ccddee'] }))],
  ['no chieftain colours', 'campaign.json', 'chieftains.colors', (f) => editJson(f, CAMPAIGN, (c) => (c.chieftains = { name: 'Hào trưởng {province}', colors: [] }))],
  ['rebel name without the province', 'campaign.json', 'rebels.name', (f) => editJson(f, CAMPAIGN, (c) => (c.rebels = { name: 'Nghĩa quân', colors: ['#ccddee'] }))],
  ['no rebel colours', 'campaign.json', 'rebels.colors', (f) => editJson(f, CAMPAIGN, (c) => (c.rebels = { name: 'Nghĩa quân {province}', colors: [] }))],
  ['missing number', 'balance.json', 'supply.totalMax', (f) => editJson(f, BALANCE, (b) => delete b.supply.totalMax)],
  ['no tribute of vassals', 'balance.json', 'vassals.tribute', (f) => editJson(f, BALANCE, (b) => delete b.vassals.tribute)],
  ['no first tickets', 'balance.json', 'tickets.start', (f) => editJson(f, BALANCE, (b) => delete b.tickets.start)],
  ['tickets all the time', 'balance.json', 'tickets.every', (f) => editJson(f, BALANCE, (b) => (b.tickets.every = 0))],
  ['votes without steps', 'balance.json', 'vote.step', (f) => editJson(f, BALANCE, (b) => (b.vote.step = 0))],
  ['calls without a wait', 'balance.json', 'calls.retry', (f) => editJson(f, BALANCE, (b) => (b.calls.retry = 0))],
  ['a vote that is never over', 'balance.json', 'council.splitAfter', (f) => editJson(f, BALANCE, (b) => (b.council.splitAfter = 1.5))],
  ['punishment without an end', 'balance.json', 'tyranny.afterPeace', (f) => editJson(f, BALANCE, (b) => (b.tyranny.afterPeace = 100))],
  ['a level above everything', 'balance.json', 'tyranny.warnAt', (f) => editJson(f, BALANCE, (b) => (b.tyranny.warnAt = 101))],
  ['votes without weight', 'balance.json', 'council.mostWeight', (f) => editJson(f, BALANCE, (b) => (b.council.mostWeight = 0))],
  ['half a wish', 'balance.json', 'vote.maxWishes', (f) => editJson(f, BALANCE, (b) => (b.vote.maxWishes = 1.5))],
  ['annexing in no time', 'balance.json', 'vassals.annexTurns', (f) => editJson(f, BALANCE, (b) => (b.vassals.annexTurns = 0))],
  ['vassals that leave at once', 'balance.json', 'vassals.restlessTurns', (f) => editJson(f, BALANCE, (b) => (b.vassals.restlessTurns = 0.5))],
  ['mistyped number', 'balance.json', 'difficulty.hard.garrison', (f) => editJson(f, BALANCE, (b) => (b.difficulty.hard.garrison = '1500'))],
  ['negative number', 'balance.json', 'combat.militia', (f) => editJson(f, BALANCE, (b) => (b.combat.militia = -1))],
  ['chieftains larger than they can be', 'balance.json', 'chieftains', (f) => editJson(f, BALANCE, (b) => (b.chieftains.minProvinces = 9))],
  ['ranks out of order', 'balance.json', 'ranks[1].wins', (f) => editJson(f, BALANCE, (b) => (b.ranks[1].wins = 2))],
  ['more ranks than the map can show', 'balance.json', 'ranks', (f) => editJson(f, BALANCE, (b) => b.ranks.push({ name: 'Soái', wins: 30, bonus: 0.2 }))],
  ['no ranks', 'balance.json', 'ranks', (f) => editJson(f, BALANCE, (b) => delete b.ranks)],
  ['no starting mix', 'balance.json', 'start.mixes', (f) => editJson(f, BALANCE, (b) => (b.start.mixes = []))],
  ['attack value of an unknown class', 'balance.json', 'attack.voi', (f) => editJson(f, BALANCE, (b) => (b.attack.voi = 1))],
  ['class without a defence value', 'balance.json', 'defence', (f) => editJson(f, BALANCE, (b) => { b.defence = {}; })],
  ['unknown siege class', 'balance.json', 'siegeClass', (f) => editJson(f, BALANCE, (b) => (b.siegeClass = 'voi'))],
  ['starting mix of an unknown class', 'balance.json', 'start.mixes[0][0].class', (f) => editJson(f, BALANCE, (b) => (b.start.mixes[0][0].class = 'voi'))],
  ['unknown building role', 'balance.json', 'buildings.wall', (f) => editJson(f, BALANCE, (b) => (b.buildings.wall = 'luy'))],
  ['unknown buildable', 'balance.json', 'buildable[0]', (f) => editJson(f, BALANCE, (b) => (b.buildable[0] = 'luy'))],
  ['unknown buildable on occupied land', 'balance.json', 'buildableOccupied[0]', (f) => editJson(f, BALANCE, (b) => (b.buildableOccupied[0] = 'luy'))],
  ['buildable without a price', 'balance.json', 'construction', (f) => editJson(f, BALANCE, (b) => delete b.construction.trai)],
  ['price of an unknown building', 'balance.json', 'construction.luy', (f) => editJson(f, BALANCE, (b) => (b.construction.luy = b.construction.trai))],
  ['a building that needs an unknown one', 'balance.json', 'construction.trai.needs', (f) => editJson(f, BALANCE, (b) => (b.construction.trai.needs = 'luy'))],
  ['buildings that need each other', 'balance.json', 'construction.trai.needs', (f) => editJson(f, BALANCE, (b) => { b.construction.trai.needs = 'thanh'; b.construction.thanh.needs = 'trai'; })],
  ['a negative price', 'balance.json', 'construction.trai.price', (f) => editJson(f, BALANCE, (b) => (b.construction.trai.price = -1))],
  ['a wall without what it needs', 'campaign.json', 'buildings.a[0]', (f) => editJson(f, BALANCE, (b) => (b.construction.thanh.needs = 'trai'))],
  ['a retired building that is still there', 'buildings.json', 'retired[1]', (f) => editJson(f, 'units/it/buildings.json', (u) => (u.retired = ['kho', 'trai']))],
  ['a class without a wage', 'balance.json', 'economy.wages', (f) => editJson(f, BALANCE, (b) => (b.economy.wages = {}))],
  ['the price of an unknown class', 'balance.json', 'economy.prices.voi', (f) => editJson(f, BALANCE, (b) => (b.economy.prices.voi = 1))],
  ['a price that is not a whole number', 'balance.json', 'construction.trai.price', (f) => editJson(f, BALANCE, (b) => (b.construction.trai.price = 499.5))],
  ['assimilation in no time', 'balance.json', 'assimilation.turns', (f) => editJson(f, BALANCE, (b) => (b.assimilation.turns = 0))],
  ['rebel money that is not a whole number', 'balance.json', 'stability.rebelMoney', (f) => editJson(f, BALANCE, (b) => (b.stability.rebelMoney = 0.5))],
  ['land that is more than content when it is ceded', 'balance.json', 'stability.ceded', (f) => editJson(f, BALANCE, (b) => (b.stability.ceded = 101))],
  ['a guard of less than nobody', 'balance.json', 'stability.guardMen', (f) => editJson(f, BALANCE, (b) => (b.stability.guardMen = -1))],
  ['start money that is not a whole number', 'balance.json', 'economy.startMoney', (f) => editJson(f, BALANCE, (b) => (b.economy.startMoney = 0.5))],
  ['a peace that asks for money for nothing', 'balance.json', 'economy.moneyPerPoint', (f) => editJson(f, BALANCE, (b) => (b.economy.moneyPerPoint = 0))],
  ['a peace that asks for men for nothing', 'balance.json', 'peace.menPerPoint', (f) => editJson(f, BALANCE, (b) => (b.peace.menPerPoint = 0))],
  ['a kind of land nobody knows', 'map.json', 'provinces[0].terrain', (f) => editJson(f, MAP, (m) => (m.provinces[0].terrain = 'swamp'))],
  ['a building that takes no time', 'balance.json', 'construction.trai.turns', (f) => editJson(f, BALANCE, (b) => (b.construction.trai.turns = 0))],
  ['a building that takes half a turn more', 'balance.json', 'construction.trai.turns', (f) => editJson(f, BALANCE, (b) => (b.construction.trai.turns = 1.5))],
  ['a building without a time', 'balance.json', 'construction.trai.turns', (f) => editJson(f, BALANCE, (b) => delete b.construction.trai.turns)],
  ['a building that earns less than nothing', 'balance.json', 'construction.trai.money', (f) => editJson(f, BALANCE, (b) => (b.construction.trai.money = -1))],
  ['a coast that is neither yes nor no', 'balance.json', 'construction.trai.coast', (f) => editJson(f, BALANCE, (b) => (b.construction.trai.coast = 'yes'))],
  ['no growth for a kind of land', 'balance.json', 'economy.growth.hills', (f) => editJson(f, BALANCE, (b) => delete b.economy.growth.hills)],
  ['a level of taxes that is missing', 'balance.json', 'taxLevels.high', (f) => editJson(f, BALANCE, (b) => delete b.taxLevels.high)],
  ['a level of taxes that takes less than nothing', 'balance.json', 'taxLevels.low.rate', (f) => editJson(f, BALANCE, (b) => (b.taxLevels.low.rate = -1))],
  ['no start money', 'balance.json', 'economy.startMoney', (f) => editJson(f, BALANCE, (b) => delete b.economy.startMoney)],
  ['duplicate px', 'map.json', 'provinces[1].px', (f) => editJson(f, MAP, (m) => (m.provinces[1].px = 1))],
  ['duplicate province', 'map.json', 'provinces[1].id', (f) => editJson(f, MAP, (m) => (m.provinces[1].id = 'a'))],
  ['link to unknown province', 'map.json', 'links[0].b', (f) => editJson(f, MAP, (m) => (m.links[0].b = 'z'))],
  ['a sea zone with the id of a province', 'map.json', 'seas[0].id', (f) => withSea(f, (m) => (m.seas[0].id = 'a'))],
  ['a sea zone with the px of a province', 'map.json', 'seas[0].px', (f) => withSea(f, (m) => (m.seas[0].px = 1))],
  ['two sea zones with the same px', 'map.json', 'seas[1].px', (f) => withSea(f, (m) => (m.seas[1].px = 101))],
  ['a way over the sea between two provinces', 'map.json', 'seaLinks[0]', (f) => withSea(f, (m) => (m.seaLinks[0].b = 'b'))],
  ['a way to an unknown sea zone', 'map.json', 'seaLinks[0].b', (f) => withSea(f, (m) => (m.seaLinks[0].b = 'z'))],
  ['raster of the wrong size', 'provinces-0.u16.gz', '', (f) => ({ ...f, 'maps/ti-hon/provinces-0.u16.gz': raster(10, 19, () => 1) })],
  ['raster that is not gzip', 'provinces-0.u16.gz', '', (f) => ({ ...f, 'maps/ti-hon/provinces-0.u16.gz': new Uint8Array([1, 2, 3]) })],
  ['zero-sized bounds', 'map.json', 'bounds', (f) => editJson(f, MAP, (m) => (m.bounds = [0, 0, 0, 0]))],
  ['circular extends', 'pack.json', 'extends', (f) => editJson(f, 'rules/co-ban/pack.json', (p) => (p.extends = 'ke-thua'))],
  ['broken content file', 'balance.json', '', (f) => ({ ...f, 'rules/ke-thua/balance.json': '{,' })],
];

test.each(cases)('%s blocks the campaign and points at the place', async (_name, file, path, change) => {
  const { bundle, issues } = await load(change(tinyPacks()));
  const errors = issues.filter((issue) => issue.level === 'error');
  expect(bundle).toBeNull();
  expect(errors.some((issue) => issue.file.endsWith(file) && issue.path === path && issue.message.length > 0)).toBe(true);
});

test('every mistake is reported at once', async () => {
  const { issues } = await load(editJson(tinyPacks(), CAMPAIGN, (c) => { c.owners.z = 'do'; c.era = 'khong-co'; }));
  expect(issues.map((issue) => issue.path).sort()).toEqual(['era', 'owners.z']);
});

test('a province missing from the raster is only a warning', async () => {
  const { bundle, issues } = await load({ ...tinyPacks(), 'maps/ti-hon/provinces-1.u16.gz': raster(10, 20, () => 2) });
  expect(bundle).not.toBeNull();
  expect(issues).toMatchObject([{ level: 'warning', path: 'provinces[3].px' }]);
});

test('raster codes that nothing declares are warnings', async () => {
  const removed = await load(editJson(editJson(tinyPacks(), MAP, (m) => { m.provinces.splice(2, 1); m.links = []; m.regions = []; }), CAMPAIGN, (c) => { c.regionColors = {}; delete c.population.c; }));
  expect(removed.bundle).not.toBeNull();
  expect(removed.issues.map((issue) => [issue.level, issue.path])).toEqual([['warning', 'provinces'], ['warning', 'regions']]);
  expect(removed.issues[0]?.message).toContain('3');
});

test('land is plain unless the map says otherwise', async () => {
  const { bundle, issues } = await load(editJson(tinyPacks(), MAP, (m) => (m.provinces[1].terrain = 'mountain')));
  expect(issues).toEqual([]);
  expect(bundle?.map.provinces.map(({ terrain }) => terrain)).toEqual(['plain', 'mountain', 'plain', 'plain']);
});

test('a mistake in a parent pack is reported in the parent file', async () => {
  let files = editJson(tinyPacks(), 'symbols/kieu-hai/pack.json', (p) => (p.extends = 'kieu-mot'));
  files = editJson(files, CAMPAIGN, (c) => (c.symbols = 'kieu-hai'));
  files = editJson(files, 'symbols/kieu-mot/style.json', (s) => (s.sea = 'xanh'));
  const { ['symbols/kieu-hai/style.json']: _removed, ...withoutStyle } = files;
  expect((await load(withoutStyle)).issues).toMatchObject([{ file: 'packs/symbols/kieu-mot/style.json', path: 'sea' }]);
  const partial = { ...files, 'symbols/kieu-hai/style.json': '{"land":"#ffffff"}' };
  expect((await load(partial)).issues).toMatchObject([{ file: 'packs/symbols/kieu-mot/style.json', path: 'sea' }]);
});

test('a map may bring the shape of its mountains; a file that is not right only warns', async () => {
  const HILLS = 'maps/ti-hon/hills.json';
  const levels = [[[[0, 0], [5, 0], [5, 5]]], []];
  const plain = await load(tinyPacks());
  expect([plain.bundle?.hills, plain.issues]).toEqual([null, []]);
  expect((await load({ ...tinyPacks(), [HILLS]: JSON.stringify({ levels }) })).bundle?.hills).toEqual(levels);
  for (const text of ['{"levels":[[[[0,0],[5,"x"],[5,5]]]]}', '{"levels":3}', '{}', 'null', '{"levels":[[[[0,0', '{"levels":[[[[0,0],[1,1]]]]}']) {
    const { bundle, issues } = await load({ ...tinyPacks(), [HILLS]: text });
    expect(bundle?.hills).toBeNull();
    expect(issues).toMatchObject([{ level: 'warning', file: `packs/${HILLS}` }]);
  }
});

test('a style may name the eras whose towns look modern', async () => {
  const STYLE = 'symbols/kieu-mot/style.json';
  expect((await load(tinyPacks())).bundle?.style.townEras).toEqual({});
  expect((await load(editJson(tinyPacks(), STYLE, (s) => (s.townEras = { sau: 'modern' })))).bundle?.style.townEras).toEqual({ sau: 'modern' });
  expect((await load(editJson(tinyPacks(), STYLE, (s) => (s.townEras = { sau: 'x' })))).issues).toMatchObject([{ level: 'error', file: `packs/${STYLE}`, path: 'townEras.sau' }]);
});

test('a style may name the eras that fight with guns', async () => {
  const STYLE = 'symbols/kieu-mot/style.json';
  expect((await load(tinyPacks())).bundle?.style.battleEras).toEqual({});
  expect((await load(editJson(tinyPacks(), STYLE, (s) => (s.battleEras = { sau: 'bombs' })))).issues).toMatchObject([{ level: 'error', file: `packs/${STYLE}`, path: 'battleEras.sau' }]);

  let files = editJson(tinyPacks(), 'symbols/kieu-hai/pack.json', (p) => (p.extends = 'kieu-mot'));
  files = editJson(files, CAMPAIGN, (c) => (c.symbols = 'kieu-hai'));
  files = editJson(files, STYLE, (s) => (s.battleEras = { xua: 'melee', sau: 'guns' }));
  files = { ...files, 'symbols/kieu-hai/style.json': '{"battleEras":{"xua":"guns"}}' };
  expect((await load(files)).bundle?.style.battleEras).toEqual({ xua: 'guns', sau: 'guns' });
});

test('a building may have an image of its own for the era', async () => {
  const { ['symbols/kieu-mot/buildings/trai.svg']: image, ...files } = tinyPacks();
  expect((await load({ ...files, 'symbols/kieu-mot/buildings/trai-xua.svg': image! })).issues).toEqual([]);
});

test('missing and unreadable images are warnings that name the file', async () => {
  const { ['symbols/kieu-mot/buildings/trai.svg']: _removed, ...files } = tinyPacks();
  const { bundle, issues } = await load({ ...files, 'symbols/kieu-mot/units/linh-xua.svg': 'not svg' });
  expect(bundle).not.toBeNull();
  expect(issues.map((issue) => [issue.level, issue.file]).sort()).toEqual([['warning', 'packs/symbols/kieu-mot/buildings/trai.svg'], ['warning', 'packs/symbols/kieu-mot/units/linh-xua.svg']]);
});

test('a pack no campaign uses can be checked on its own', async () => {
  const check = async (files: Files, type: 'maps' | 'rules' | 'units' | 'symbols', id: string) => {
    const source = memorySource(files);
    return checkPack(source, await loadCatalog(source), type, id);
  };
  expect(await check(tinyPacks(), 'symbols', 'kieu-hai')).toEqual([]);
  expect(await check({ ...tinyPacks(), 'symbols/kieu-hai/style.json': '{ broken' }, 'symbols', 'kieu-hai')).toMatchObject([{ level: 'error', file: 'packs/symbols/kieu-hai/style.json' }]);
  expect(await check(editJson(tinyPacks(), MAP, (m) => (m.zoom.max = 'x')), 'maps', 'ti-hon')).toMatchObject([{ path: 'zoom.max' }]);
});

test('names are normalised to NFC', async () => {
  const { bundle } = await load(editJson(tinyPacks(), MAP, (m) => (m.provinces[0].name = 'Hoa Lư'.normalize('NFD'))));
  expect(bundle?.map.provinces[0]?.name).toBe('Hoa Lư'.normalize('NFC'));
});

test('the name for unowned land comes from the campaign, with a neutral default', async () => {
  expect((await load(tinyPacks())).bundle?.campaign.unownedName).toBe('Vô chủ');
  const named = await load(editJson(tinyPacks(), CAMPAIGN, (c) => (c.unownedName = 'Bộ lạc')));
  expect(named.bundle?.campaign.unownedName).toBe('Bộ lạc');
});

test('rebels are optional', async () => {
  const plain = await load(tinyPacks());
  expect([plain.bundle?.campaign.rebels, plain.issues]).toEqual([null, []]);
  const rebels = { name: 'Nghĩa quân {province}', colors: ['#ccddee'] };
  expect((await load(editJson(tinyPacks(), CAMPAIGN, (c) => (c.rebels = rebels)))).bundle?.campaign.rebels).toEqual(rebels);
});

test('chieftains are optional', async () => {
  expect((await load(tinyPacks())).bundle?.campaign.chieftains).toBeNull();
  const chieftains = { name: 'Hào trưởng {province}', colors: ['#ccddee'] };
  expect((await load(editJson(tinyPacks(), CAMPAIGN, (c) => (c.chieftains = chieftains)))).bundle?.campaign.chieftains).toEqual(chieftains);
});

test('an unknown campaign returns an error instead of throwing', async () => {
  const source = memorySource(tinyPacks());
  const { bundle, issues } = await loadBundle(source, await loadCatalog(source), 'khong-co');
  expect(bundle).toBeNull();
  expect(issues).toHaveLength(1);
});

test('a campaign may tell what its countries and provinces believe', async () => {
  const { bundle, issues } = await load(editJson(tinyPacks(), CAMPAIGN, twoReligions));
  expect(issues).toEqual([]);
  expect(bundle?.campaign).toMatchObject({ religions: [{ id: 'sun', name: 'Sun' }, { id: 'moon', name: 'Moon' }], provinceReligions: { a: { sun: 0.3, moon: 0.7 }, b: 'sun', c: 'moon', d: 'sun' } });
  expect(bundle?.campaign.factions.map(({ religion }) => religion)).toEqual(['sun', 'sun']);
  const without = (await load(tinyPacks())).bundle?.campaign;
  expect([without?.religions, without?.provinceReligions, without?.factions[0]?.religion]).toEqual([[], {}, '']);
});

test('a province may have several cultures', async () => {
  const files = editJson(tinyPacks(), CAMPAIGN, (c) => twoCultures(c, { nui: 0.3, xuoi: 0.7 }));
  const { bundle, issues } = await load(files);
  expect(issues.filter((issue) => issue.level === 'error')).toEqual([]);
  expect(bundle?.campaign.provinceCultures).toEqual({ a: { nui: 0.3, xuoi: 0.7 }, b: 'xuoi', c: 'nui', d: 'xuoi' });
});

test('a map may have sea zones, and one without them is complete', async () => {
  const plain = await load(tinyPacks());
  expect([plain.bundle?.map.seas, plain.bundle?.map.seaLinks]).toEqual([[], []]);
  const { bundle, issues } = await load(withSea(tinyPacks()));
  expect(issues).toEqual([]);
  expect(bundle?.map.seas.map(({ id, px }) => [id, px])).toEqual([['vung', 101], ['khoi', 102]]);
  expect(bundle?.map.seaLinks).toHaveLength(2);
});

test('a sea zone nobody can click and a code nobody declared are only reported', async () => {
  const files = { ...withSea(tinyPacks()), 'maps/ti-hon/seas-0.u16.gz': raster(5, 20, (_, r) => (r < 10 ? 101 : 103)) };
  const { bundle, issues } = await load(files);
  expect(bundle).not.toBeNull();
  expect(issues.map(({ path, level }) => [path, level])).toEqual([['seas[1].px', 'warning'], ['seas', 'warning']]);
});

test('a calendar is optional, but has to hold real dates', async () => {
  const withCalendar = (change: object) => load(editJson(tinyPacks(), CAMPAIGN, (c) => { c.calendar = { year: 966, month: 1, day: 1, daysPerTurn: 10, ...change }; }));
  expect((await load(tinyPacks())).bundle?.campaign.calendar).toBeNull();
  expect((await withCalendar({})).bundle?.campaign.calendar).toEqual({ year: 966, month: 1, day: 1, daysPerTurn: 10 });
  for (const [field, value] of [['month', 13], ['day', 31], ['daysPerTurn', 0], ['year', 1.5]] as const) {
    const { bundle, issues } = await withCalendar({ [field]: value });
    expect(bundle).toBeNull();
    expect(issues.map(({ path }) => path)).toEqual([`calendar.${field}`]);
  }
});

test('boons are checked: their kind, their size and the buildings they are for', async () => {
  const withBoon = async (boon: unknown) => {
    const { bundle, issues } = await load(editJson(tinyPacks(), BALANCE, (b) => { b.boons = { thu: boon }; }));
    return { boon: bundle?.balance.boons.thu, paths: issues.map(({ path }) => path) };
  };
  expect(await withBoon({ kind: 'money', value: 500 })).toEqual({ boon: { kind: 'money', value: 500, buildings: [] }, paths: [] });
  expect(await withBoon({ kind: 'build', value: 0.4, buildings: ['trai'] })).toEqual({ boon: { kind: 'build', value: 0.4, buildings: ['trai'] }, paths: [] });
  expect((await withBoon({ kind: 'luck', value: 1 })).paths).toEqual(['boons.thu.kind']);
  expect((await withBoon({ kind: 'attack', value: 0 })).paths).toEqual(['boons.thu.value']);
  expect((await withBoon({ kind: 'money', value: 1.5 })).paths).toEqual(['boons.thu.value']);
  expect((await withBoon({ kind: 'wage', value: 1 })).paths).toEqual(['boons.thu.value']);
  expect((await withBoon({ kind: 'build', value: 0.4 })).paths).toEqual(['boons.thu.buildings']);
  expect((await withBoon({ kind: 'build', value: 0.4, buildings: ['ao-ca'] })).paths).toEqual(['boons.thu.buildings[0]']);
  const without = await load(editJson(tinyPacks(), BALANCE, (b) => { delete b.boons; }));
  expect(without.bundle?.balance.boons).toEqual({});
});

test('the year of history is optional, and needs a calendar that begins before it', async () => {
  const calendar = { year: 966, month: 1, day: 1, daysPerTurn: 10 };
  const unification = { year: 968, text: 'So it was.' };
  const withHistory = (change: object) => load(editJson(tinyPacks(), CAMPAIGN, (c) => Object.assign(c, change)));
  expect((await load(tinyPacks())).bundle?.campaign.unification).toBeNull();
  expect((await withHistory({ calendar, unification })).bundle?.campaign.unification).toEqual(unification);
  const pathsOf = async (change: object) => (await withHistory(change)).issues.map(({ path }) => path);
  expect(await pathsOf({ unification })).toEqual(['unification']);
  expect(await pathsOf({ calendar, unification: { ...unification, year: 965 } })).toEqual(['unification.year']);
  expect(await pathsOf({ calendar, unification: { year: 968 } })).toEqual(['unification.text']);
});

test('what a new country begins with is optional, and has to make sense', async () => {
  const withFounding = (founding: unknown) => load(editJson(tinyPacks(), BALANCE, (b) => { b.founding = founding; if (founding === undefined) delete b.founding; b.construction.trai.needs = 'thanh'; }));
  const founding = { extra: 2, people: 30000, buildings: ['thanh', 'trai'] };
  expect((await withFounding(undefined)).bundle?.balance.founding).toBeNull();
  expect((await withFounding(founding)).bundle?.balance.founding).toEqual(founding);
  const pathsOf = async (change: object) => (await withFounding({ ...founding, ...change })).issues.map(({ path }) => path);
  expect(await pathsOf({ buildings: ['lau-dai'] })).toEqual(['founding.buildings[0]']);
  expect(await pathsOf({ buildings: ['trai'] })).toEqual(['founding.buildings[0]']);
  expect(await pathsOf({ extra: -1, people: 0.5 })).toEqual(['founding.extra', 'founding.people']);
});

test('nothing may be called like the country of the player', async () => {
  const { bundle, issues } = await load(editJson(tinyPacks(), CAMPAIGN, (c) => { c.factions[1].id = 'founded'; c.owners.d = 'founded'; }));
  expect([bundle, issues.map(({ path }) => path)]).toEqual([null, ['factions[1].id']]);
  // Its saved game would be the one of the campaign "thu" with a country of one's own.
  const catalog = await loadCatalog(memorySource(editJson(tinyPacks(), 'campaigns/thu/pack.json', (pack) => { pack.id = 'thu--founded'; })));
  expect([catalog.packs.campaigns.size, catalog.issues.map(({ path, level }) => [path, level])]).toEqual([0, [['id', 'error']]]);
});

const FLAGS = 'symbols/kieu-mot/flags.json';
const tinyKit = () => ({ paints: ['#EF8577'], inks: ['#15181c'], designs: [{ id: 'plain', name: 'Trơn', d: '' }, { id: 'half', name: 'Nửa', d: 'M0 0H90V30.5H0Z' }], emblems: [{ id: 'star', name: 'Sao', d: 'M1,2l-3 4.5e1a5 5 0 1 0 1 1z' }] });

test('a kit for flags is optional, and comes from the pack that is extended when there is none', async () => {
  expect(await load(tinyPacks())).toMatchObject({ bundle: { flagKit: null }, issues: [] });
  const files = { ...tinyPacks(), [FLAGS]: JSON.stringify(tinyKit()) };
  expect((await load(files)).bundle?.flagKit).toEqual({ ...tinyKit(), paints: ['#ef8577'] });
  const child = editJson(editJson(files, 'symbols/kieu-hai/pack.json', (pack) => { pack.extends = 'kieu-mot'; }), CAMPAIGN, (c) => { c.symbols = 'kieu-hai'; });
  expect((await load(child)).bundle?.flagKit?.emblems.map(({ id }) => id)).toEqual(['star']);
  expect((await load({ ...tinyPacks(), [FLAGS]: JSON.stringify({ ...tinyKit(), emblems: [] }) })).bundle?.flagKit?.emblems).toEqual([]);
});

test('mistakes in a kit for flags are found where they are', async () => {
  const wrong: [(kit: any) => void, string][] = [
    [(kit) => (kit.designs[1].id = 'plain'), 'designs[1].id'], [(kit) => (kit.paints = ['red']), 'paints[0]'], [(kit) => (kit.inks[0] = 3), 'inks[0]'],
    [(kit) => (kit.emblems[0].d = 'M0 0"/><script>'), 'emblems[0].d'], [(kit) => (kit.designs[1].d = 7), 'designs[1].d'], [(kit) => (kit.emblems[0].name = ''), 'emblems[0].name'],
    [(kit) => (kit.paints = []), 'paints'], [(kit) => (kit.inks = []), 'inks'], [(kit) => (kit.designs = []), 'designs'], [(kit) => delete kit.emblems, 'emblems'],
  ];
  for (const [change, path] of wrong) {
    const kit = tinyKit();
    change(kit);
    const files = { ...tinyPacks(), [FLAGS]: JSON.stringify(kit) };
    const { bundle, issues } = await load(files);
    expect([path, bundle, issues.map((one) => [one.path, one.file])]).toEqual([path, null, [[path, `packs/${FLAGS}`]]]);
    // Also when no campaign uses the pack.
    const source = memorySource(files);
    expect((await checkPack(source, await loadCatalog(source), 'symbols', 'kieu-mot')).map((one) => one.path)).toEqual([path]);
  }
});

test('how hard every beginning is may be told, for lords and provinces that exist', async () => {
  const withStarts = (starts: unknown) => load(editJson(tinyPacks(), CAMPAIGN, (c) => { c.starts = starts; }));
  expect((await load(tinyPacks())).bundle?.campaign.starts).toBeNull();
  const starts = { lords: { do: 100 }, empty: { c: [52.5, 0] } };
  expect((await withStarts(starts)).bundle?.campaign.starts).toEqual(starts);
  const pathsOf = async (change: object) => (await withStarts({ ...starts, ...change })).issues.map(({ path }) => path);
  expect(await pathsOf({ lords: { tim: 5 } })).toEqual(['starts.lords.tim']);
  expect(await pathsOf({ lords: { do: 101 } })).toEqual(['starts.lords.do']);
  expect(await pathsOf({ empty: { z: [5] } })).toEqual(['starts.empty.z']);
  expect(await pathsOf({ empty: { c: [5, -1] } })).toEqual(['starts.empty.c[1]']);
  expect(await pathsOf({ empty: { c: [] } })).toEqual(['starts.empty.c']);
});

describe('buildings of a units pack', () => {
  const BUILDINGS = 'units/it/buildings.json';
  const edit = (change: (first: any) => void) => editJson(tinyPacks(), BUILDINGS, (b) => change(b.buildings[0]));

  test('stand inside of the walls unless the pack says something else', async () => {
    const inside = async (files: Files) => (await load(files)).bundle?.units.buildings.map(({ isInside }) => isInside);
    expect(await inside(tinyPacks())).toEqual([true, true]);
    expect(await inside(edit((first) => (first.inside = false)))).toEqual([false, true]);
  });

  test('may have another name in the era of the campaign', async () => {
    const files = editJson(edit((first) => (first.names = { sau: 'Trại mới' })), 'units/it/units.json', (u) => u.eras.push({ id: 'sau', name: 'Sau' }));
    const nameIn = async (era: string) => (await load(editJson(files, CAMPAIGN, (c) => (c.era = era)))).bundle?.units.buildings[0]?.name;
    expect([await nameIn('xua'), await nameIn('sau')]).toEqual(['Thành', 'Trại mới']);
  });

  test.each([
    ['inside', 'buildings[0].inside', (first: any) => (first.inside = 'x')],
    ['a name for an unknown era', 'buildings[0].names.mai', (first: any) => (first.names = { mai: 'Trại' })],
  ])('with a wrong %s are refused', async (_, path, change) => {
    const { bundle, issues } = await load(edit(change));
    expect(bundle).toBeNull();
    expect(issues.map((issue) => issue.path)).toEqual([path]);
  });

  test('need no farm among them', async () => {
    const { bundle, issues } = await load(editJson(tinyPacks(), BALANCE, (b) => delete b.buildings.farm));
    expect([bundle?.balance.buildings.farm, issues]).toEqual([null, []]);
    expect((await load(editJson(tinyPacks(), BALANCE, (b) => (b.buildings.farm = 'luy')))).issues.map(({ path }) => path)).toEqual(['buildings.farm']);
  });
});

test('the outer two levels of the zoom may be left out', async () => {
  expect((await load(tinyPacks())).bundle?.map.zoom).toEqual({ max: 120, mid: 30, near: 60 });
  const { bundle, issues } = await load(editJson(tinyPacks(), MAP, (m) => Object.assign(m.zoom, { names: 10, close: 100 })));
  expect([bundle?.map.zoom, issues]).toEqual([{ max: 120, mid: 30, near: 60, names: 10, close: 100 }, []]);
});

test('rules may leave tyranny out', async () => {
  const { bundle, issues } = await load(editJson(tinyPacks(), BALANCE, (b) => { delete b.tyranny; }));
  expect([bundle?.balance.tyranny, issues]).toEqual([null, []]);
});
