import { beforeAll, describe, expect, test } from 'vitest';
import { applyCommand, orderProblem } from '../../src/core/commands.ts';
import { buildGraph } from '../../src/core/graph.ts';
import type { World } from '../../src/core/rules.ts';
import { fromSave, toSave } from '../../src/core/save.ts';
import { startGame } from '../../src/core/setup.ts';
import { changeHands, homecoming, menOf, type GameState } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { LUOC_DO, realWorlds, SU_CHEP } from '../helpers/realWorld.ts';

let w: World;
let other: World;
/** A position in the middle of a war, with something in every list. */
let busy: GameState;
beforeAll(async () => {
  const worlds = await realWorlds();
  [w, other] = [worlds[SU_CHEP]!, worlds[LUOC_DO]!];
  busy = startGame(w, { player: 'dinh-bo-linh', difficulty: 'hard', seed: 5 });
  busy = applyCommand(w, busy, { type: 'declareWar', on: 4 }).state;
  for (let turn = 0; turn < 8; turn++) busy = runTurn(w, attackSomething(busy)).state;
  busy.alliances.push({ sides: [0, 7], until: 30, since: 3 });
  busy.wars[0]!.helpers[0].push({ faction: 7, men: 4000, lost: 1200, against: 1 });
  busy.wars[0]!.quiet = [12, 0];
  busy.wars[0]!.stakes[1].killed += 900;
  busy.wars[0]!.stakes[1].killedBy = { 7: 900 };
  busy.opinions['0-3'] = -45;
  busy.efforts.push({ from: 0, to: 3, kind: 'provoke', until: 40 });
  busy.truces.push({ sides: [0, 6], until: 30 });
  busy.refusals.push({ sides: [4, 0], until: 25 }, { sides: [0, 6], until: 26, isRenewal: true });
  busy.peaceOffers.push({ from: 4, terms: null }, { from: 6, terms: { take: [2], give: [3, 5], money: 250, helped: [{ faction: 7, money: 120 }] } });
  busy.refusals.push({ sides: [0, 7], until: 27, isCall: true });
  Object.assign(busy.wars[0]!, { isUnjust: true, isPunitive: true });
  busy.factions[1]!.tyranny = 62.25;
  busy.calls.push({ from: 7, on: 5 });
  busy.parleys.push(
    { by: 7, on: 5, kind: 'white', terms: null, demand: null, isAnswer: true }, { by: 7, on: 6, kind: 'terms', terms: { take: [2], give: [], money: 0, helped: [{ faction: 0, money: 40 }] }, demand: null, isAnswer: false },
    { by: 7, on: 4, kind: 'demand', terms: null, demand: { provinces: [3], men: 0, money: 10, vassal: true, shares: [{ faction: 0, provinces: [5, 6], money: 20, men: 500 }] }, isAnswer: false },
  );
  busy.renewals.push({ by: 4, kind: 'truce' });
  busy.allianceAsked[7] = 3;
  busy.corps[0]!.wins = 3.25;
  Object.assign(busy.factions[2]!, { money: 4321, tickets: 3, taxLevel: 'high', taxed: { level: 'high', turns: 3 } });
  Object.assign(busy.factions[3]!, { lord: 0, sworn: 4, restless: 3, money: -1234, debt: 4, isSinking: true });
  busy.annexations.push({ by: 0, of: 3, left: 5, perTurn: 1125, prices: { 3: 4000.5, 8: 1624.5 } });
  busy.consents.push({ by: 0, of: 3, prices: { 3: 4000.5, 8: 1624.5 } }, { by: 0, of: 5 });
  busy.ballots.push({ by: 0, of: 3, bought: 8, open: [{ province: 5, percent: 43, price: 1800.5, wishes: ['cho', 'thanh'] }] });
  busy.pledges[1] = { wishes: ['thanh', 'tuong'], left: 9 };
  busy.stability[1] = 37.25;
  busy.assimilation[1] = { left: 12, from: { 'mien-nui': 0.4 } };
  busy.works[1] = { building: 'thanh', left: 3, turns: 4, paid: 2000 };
  busy.corps[0]!.homes = { 3: 200, 5: 0.5 };
  Object.assign(busy.corps[0]!, { engines: 2, full: 9000, raised: 9500, lost: 700 });
  busy.militiaLost[3] = 0.375;
  [busy.scars[3], busy.scars[4]] = [2, 1];
  busy.autoRepair = true;
  busy.repairing[3] = true;
  busy.occupier[3] = 5;
  const [first, second] = busy.corps.filter((corps) => corps.faction === 0);
  if (first && second) Object.assign(first, { order: { type: 'merge', into: second.id }, engaged: false });
});

const attackSomething = (s: GameState): GameState => {
  const corps = s.corps.find((one) => one.faction === s.player && !one.engaged);
  const to = corps && w.graph.neighbours[corps.at]?.find((next) => orderProblem(w, s, corps, { type: 'attack', to: next }) === null);
  return corps && to !== undefined ? applyCommand(w, s, { type: 'order', corps: corps.id, order: { type: 'attack', to } }).state : s;
};
const played = (world: World, s: GameState, turns: number): GameState => {
  let now = s;
  for (let turn = 0; turn < turns; turn++) now = runTurn(world, now).state;
  return now;
};
const edited = (change: (file: any) => void): string => {
  const file = JSON.parse(toSave(w.bundle, busy));
  change(file);
  return JSON.stringify(file);
};

test('a saved game opens exactly as it was and goes on the same way', () => {
  const { state, problem } = fromSave(w.bundle, toSave(w.bundle, busy));
  expect(problem).toBeNull();
  expect(state).toEqual(busy);
  expect(played(w, state!, 10)).toEqual(played(w, busy, 10));
});

test('a campaign without cultures can be saved and opened', () => {
  const campaign = { ...w.bundle.campaign, cultures: [], provinceCultures: {}, factions: w.bundle.campaign.factions.map((one) => ({ ...one, culture: '' })) };
  const plain = { ...w, bundle: { ...w.bundle, campaign } };
  const s = startGame(plain, { player: 'dinh-bo-linh', difficulty: 'normal', seed: 1 });
  expect(fromSave(plain.bundle, toSave(plain.bundle, s))).toEqual({ state: s, problem: null });
});

test('a game saved before there were vassals has none', () => {
  const { state, problem } = fromSave(w.bundle, edited((file) => {
    delete file.annexations;
    delete file.consents;
    for (const faction of file.factions) { delete faction.lord; delete faction.restless; delete faction.sworn; }
  }));
  expect(problem).toBeNull();
  expect(state?.factions.every(({ lord, restless }) => lord === null && restless === 0)).toBe(true);
  expect(state?.annexations).toEqual([]);
});

test('who has asked to go on is only read when it makes sense', () => {
  expect(fromSave(w.bundle, edited((file) => { delete file.renewals; })).state?.renewals).toEqual([]);
  expect(fromSave(w.bundle, edited((file) => { file.renewals[0].kind = 'war'; })).problem).toBe('broken');
});

test('offers of peace made before terms existed ask for a white peace', () => {
  const { state, problem } = fromSave(w.bundle, edited((file) => { file.ceasefireOffers = file.peaceOffers.map(({ from }: any) => from); delete file.peaceOffers; }));
  expect([problem, state?.peaceOffers]).toEqual([null, [{ from: 4, terms: null }, { from: 6, terms: null }]]);
  expect(fromSave(w.bundle, edited((file) => { file.peaceOffers[1].terms.take = ['khong-co']; })).problem).toBe('packs');
  expect(fromSave(w.bundle, edited((file) => { file.peaceOffers[1].terms.money = 1.5; })).problem).toBe('broken');
});

test('a vote that waits for an answer is opened as it was, and older games have neither votes nor promises', () => {
  const { state, problem } = fromSave(w.bundle, toSave(w.bundle, busy));
  expect([problem, state?.ballots, state?.pledges]).toEqual([null, busy.ballots, busy.pledges]);
  const old = fromSave(w.bundle, edited((file) => { delete file.ballots; for (const row of Object.values<any>(file.provinces)) delete row.pledge; }));
  expect([old.problem, old.state?.ballots, old.state?.pledges]).toEqual([null, [], busy.owner.map(() => null)]);
  const wrong: ((file: any) => void)[] = [
    (file) => (file.ballots[0].by = 'khong-co'), (file) => (file.ballots[0].open[0].percent = -1), (file) => (file.ballots[0].open[0].wishes = 5), (file) => (Object.values<any>(file.provinces)[1].pledge.left = 0),
  ];
  wrong.forEach((change, i) => expect([i, fromSave(w.bundle, edited(change)).problem]).toEqual([i, 'broken']));
});

test('a purchase begun when a country was bought as a whole goes on for all it has, and nobody is asked again', () => {
  const { state, problem } = fromSave(w.bundle, edited((file) => { delete file.consents; delete file.annexations[0].prices; }));
  expect(problem).toBeNull();
  const theirs = busy.owner.flatMap((owner, province) => (owner === 4 ? [province] : []));
  expect(theirs.length).toBeGreaterThan(0);
  expect(state?.annexations).toEqual([{ by: 0, of: 3, left: 5, perTurn: 1125, prices: Object.fromEntries(theirs.map((province) => [province, 5625 / theirs.length])) }]);
  expect(state?.consents).toEqual([{ by: 0, of: 3 }]);
});

test('a game saved before engines hurt the men behind a wall has all its militia, repairs nothing by itself and nobody is in debt', () => {
  const { state, problem } = fromSave(w.bundle, edited((file) => { delete file.autoRepair; for (const faction of file.factions) { delete faction.debt; delete faction.isSinking; } for (const row of Object.values<any>(file.provinces)) delete row.militiaLost; }));
  expect(problem).toBeNull();
  expect(state?.militiaLost).toEqual(busy.owner.map(() => 0));
  expect([state?.autoRepair, state?.factions.map(({ debt, isSinking }) => [debt, isSinking])]).toEqual([false, busy.factions.map(() => [0, false])]);
  expect(fromSave(w.bundle, edited((file) => (file.factions[0].money = -0.5))).problem).toBe('broken');
  expect(fromSave(w.bundle, edited((file) => (file.provinces['hoa-lu'].militiaLost = 1.5))).problem).toBe('broken');
});

test('a game saved before alliances and vassals had a beginning counts from what it knows', () => {
  const { state, problem } = fromSave(w.bundle, edited((file) => { for (const pact of file.alliances) delete pact.since; for (const faction of file.factions) delete faction.sworn; }));
  expect(problem).toBeNull();
  // Allied for 35 turns, up to turn 36.
  expect(state?.alliances.at(-1)).toEqual({ sides: [0, 7], until: 30, since: -5 });
  expect(state?.factions.map(({ sworn }) => sworn)).toEqual(busy.factions.map(() => 0));
});

test('nobody is resented or punished in a game saved before that was known', () => {
  const { state, problem } = fromSave(w.bundle, edited((file) => { for (const faction of file.factions) delete faction.tyranny; delete file.wars[0].isPunitive; }));
  expect([problem, state?.factions.every(({ tyranny }) => tyranny === 0), state?.wars[0]?.isPunitive]).toEqual([null, true, undefined]);
  for (const wrong of [-1, 101, 'much']) expect(fromSave(w.bundle, edited((file) => (file.factions[0].tyranny = wrong))).problem).toBe('broken');
});

test('a game saved before there were tickets gives everybody those of the first day', () => {
  const { state, problem } = fromSave(w.bundle, edited((file) => { for (const faction of file.factions) delete faction.tickets; }));
  expect(problem).toBeNull();
  expect(state?.factions.every(({ tickets }) => tickets === 2)).toBe(true);
  expect(fromSave(w.bundle, edited((file) => (file.factions[0].tickets = -1))).problem).toBe('broken');
});

test('a country cannot obey itself, a vassal or somebody unknown', () => {
  const wrong: ((file: any) => void)[] = [
    (file) => (file.factions[3].lord = file.factions[3].id), (file) => (file.factions[5].lord = file.factions[3].id), (file) => (file.factions[3].lord = 'khong-co'),
    (file) => (file.factions[3].restless = -1), (file) => (file.annexations[0].left = -1), (file) => (file.annexations[0].prices = { 'hoa-lu': -5 }), (file) => (file.consents[0].of = 'khong-co'), (file) => (file.consents[0].prices = { 'hoa-lu': -5 }), (file) => (file.annexations[0].of = file.annexations[0].by), (file) => (file.annexations[0].perTurn = 0.5),
  ];
  wrong.forEach((change, i) => expect([i, fromSave(w.bundle, edited(change)).problem]).toEqual([i, 'broken']));
});

test('a game saved before there was experience still opens, with nobody having any', () => {
  const { state, problem } = fromSave(w.bundle, edited((file) => file.corps.forEach((corps: any) => delete corps.wins)));
  expect(problem).toBeNull();
  expect(state?.corps.every((corps) => corps.wins === 0)).toBe(true);
});

test('a game saved before cultures were mixed and losses recovered still opens', () => {
  const { state, problem } = fromSave(w.bundle, edited((file) => {
    for (const row of Object.values<any>(file.provinces)) { delete row.cultures; row.recruits = 500; }
    for (const corps of file.corps) { delete corps.full; delete corps.lost; delete corps.raised; }
  }));
  expect(problem).toBeNull();
  expect(state?.cultures).toEqual(w.bundle.map.provinces.map(({ id }) => ({ [w.bundle.campaign.provinceCultures[id] as string]: 1 })));
  expect(state).not.toHaveProperty('recruits');
  expect(state?.corps.every((corps) => corps.full === menOf(corps) && corps.lost === 0)).toBe(true);
});

test('in a game saved before there was money, walls stand apart and buildings that are gone are left out', () => {
  const place = (file: any) => file.provinces['hoa-lu'];
  const setup = (money: number | undefined) => edited((file) => {
    for (const faction of file.factions) { delete faction.money; if (money !== undefined) faction.money = money; }
    Object.assign(place(file), { buildings: ['thanh', 'kho'], wall: 40 });
  });
  const seat = w.bundle.map.provinces.findIndex(({ id }) => id === 'hoa-lu');
  const read = (text: string) => { const { state, problem } = fromSave(w.bundle, text); return [problem, state?.buildings[seat], state?.wall[seat]]; };
  expect(read(setup(undefined))).toEqual([null, ['thanh', 'tuong'], 40]);
  expect(read(setup(100))).toEqual([null, ['thanh'], 40]);
});

test('in a game saved before there was money, lords get what they would start with', () => {
  const { state, problem } = fromSave(w.bundle, edited((file) => file.factions.forEach((faction: any) => delete faction.money)));
  expect(problem).toBeNull();
  expect(state?.factions.some(({ kind }) => kind === 'chieftain')).toBe(true);
  for (const faction of state?.factions ?? []) expect(faction.money).toBe(faction.kind === 'major' ? 1500 : 0);
});

test('in a game saved before men had a home they come from the capital, and the turn something was built is forgotten', () => {
  const { state, problem } = fromSave(w.bundle, edited((file) => {
    file.builtTurn = 7;
    for (const faction of file.factions) { delete faction.money; faction.builtTurn = 7; }
    for (const corps of file.corps) delete corps.homes;
  }));
  expect(problem).toBeNull();
  expect(state).not.toHaveProperty('builtTurn');
  for (const faction of state?.factions ?? []) expect(faction).not.toHaveProperty('builtTurn');
  for (const corps of state?.corps ?? []) expect([...homecoming(corps)]).toEqual([[state?.factions[corps.faction]?.capital, menOf(corps)]]);
});

test('a game with rebels opens as it was; without them in the file nobody is one', () => {
  const angry = structuredClone(busy);
  const at = angry.owner.findIndex((owner, province) => owner === 1 && !angry.occupier[province] && angry.factions[0]!.capital !== province);
  angry.stability[at] = 0.5;
  angry.factions[0]!.taxLevel = 'extreme';
  const risen = runTurn(w, angry).state;
  expect(risen.factions.at(-1)?.isRebel).toBe(true);
  const { state } = fromSave(w.bundle, toSave(w.bundle, risen));
  expect(state).toEqual(risen);
  expect(played(w, state!, 10)).toEqual(played(w, risen, 10));
  const old = fromSave(w.bundle, edited((file) => { for (const faction of file.factions) delete faction.isRebel; }));
  expect(old.state?.factions.some(({ isRebel }) => isRebel)).toBe(false);
});

test('in a game saved when buildings stood at once nothing is being built, and one that is gone is not built any more', () => {
  const works = (change: (file: any) => void) => fromSave(w.bundle, edited(change));
  const old = works((file) => { for (const row of Object.values<any>(file.provinces)) delete row.work; });
  expect([old.problem, old.state?.works]).toEqual([null, busy.works.map(() => null)]);
  const settled = works((file) => { for (const row of Object.values<any>(file.provinces)) delete row.assimilation; });
  expect([settled.problem, settled.state?.assimilation]).toEqual([null, busy.assimilation.map(() => null)]);
  expect(works((file) => (Object.values<any>(file.provinces)[1].assimilation.left = 0)).problem).toBe('broken');
  const calm = works((file) => { for (const row of Object.values<any>(file.provinces)) delete row.stability; });
  expect([calm.problem, calm.state?.stability]).toEqual([null, busy.stability.map(() => 100)]);
  expect(works((file) => (Object.values<any>(file.provinces)[1].stability = 101)).problem).toBe('broken');
  const retired = works((file) => (Object.values<any>(file.provinces)[1].work.building = 'kho'));
  expect([retired.problem, retired.state?.works[1]]).toEqual([null, null]);
});

test('a game saved before there were levels of taxes takes the normal one, and one that does not exist is broken', () => {
  const old = fromSave(w.bundle, edited((file) => file.factions.forEach((faction: any) => delete faction.taxLevel)));
  expect([old.problem, new Set(old.state?.factions.map(({ taxLevel }) => taxLevel))]).toEqual([null, new Set(['normal'])]);
  expect(fromSave(w.bundle, edited((file) => (file.factions[0].taxLevel = 'none'))).problem).toBe('broken');
  // Games from before a level had to be kept are free to change it.
  const free = fromSave(w.bundle, edited((file) => file.factions.forEach((faction: any) => { faction.taxLevel = 'high'; delete faction.taxed; })));
  expect(free.state?.factions[0]?.taxed).toEqual({ level: 'high', turns: w.bundle.balance.economy.taxTurns });
  expect(fromSave(w.bundle, edited((file) => (file.factions[0].taxed = { level: 'high', turns: -1 }))).problem).toBe('broken');
});

test('in a game that did not remember how large a corps was raised, it is the full strength or the men it has', () => {
  const { state, problem } = fromSave(w.bundle, edited((file) => {
    for (const corps of file.corps) delete corps.raised;
    file.corps[1].full = 1;
  }));
  expect(problem).toBeNull();
  expect([state?.corps[0]?.raised, state?.corps[1]?.raised]).toEqual([9000, menOf(busy.corps[1]!)]);
  for (const raised of [-1, 0.5, 'many']) expect(fromSave(w.bundle, edited((file) => (file.corps[0].raised = raised))).problem).toBe('broken');
});

test('a game that did not remember the most people opens with those of the first day, or of today when there are more', () => {
  const { state, problem } = fromSave(w.bundle, edited((file) => {
    for (const row of Object.values<any>(file.provinces)) delete row.peak;
    Object.assign(file.provinces['hoa-lu'], { people: 99_000 });
    Object.assign(file.provinces['chu-dien'], { people: 10 });
  }));
  expect(problem).toBeNull();
  const at = (id: string) => state?.peak[w.bundle.map.provinces.findIndex((province) => province.id === id)];
  expect([at('hoa-lu'), at('chu-dien')]).toEqual([99_000, 20_000]);
});

test('siege men of an older game become engines and the infantry that works them', () => {
  const { siegeClass, regularClass, levyClass } = w.bundle.balance;
  const { state, problem } = fromSave(w.bundle, edited((file) => {
    file.corps.forEach((corps: any) => delete corps.engines);
    file.corps[0].units = [{ class: regularClass, lag: 0, men: 1000 }, { class: siegeClass, lag: 0, men: 1100 }, { class: levyClass, lag: 0, men: 50 }];
    file.corps[0].order = { type: 'attack', to: 'hoa-lu' };
    file.corps[0].engaged = true;
    file.corps[1].units = [{ class: siegeClass, lag: 0, men: 21 }];
  }));
  expect(problem).toBeNull();
  // A corps with engines does not attack.
  expect(state?.corps[0]).toMatchObject({ engines: 2, order: null, engaged: false, units: [{ class: regularClass, lag: 0, men: 1000 }, { class: levyClass, lag: 0, men: 1150 }] });
  expect(state?.corps[1]).toMatchObject({ engines: 0, units: [{ class: levyClass, lag: 0, men: 21 }] });
});

test('provinces and factions are written by id, never by index', () => {
  const file = JSON.parse(toSave(w.bundle, busy));
  expect(file).toMatchObject({ format: 1, campaign: SU_CHEP, packs: { map: 'bac-bo', rules: 'co-ban', units: 'sau-thoi-ky', symbols: 'ban-do-tac-chien' }, player: 'dinh-bo-linh' });
  expect(Object.keys(file.provinces).sort()).toEqual(w.bundle.map.provinces.map((province) => province.id).sort());
  expect(file.corps[0]).toMatchObject({ faction: busy.factions[busy.corps[0]!.faction]!.id, at: w.bundle.map.provinces[busy.corps[0]!.at]!.id });
});

test('a map whose provinces were put in another order still opens the game correctly', () => {
  const text = toSave(w.bundle, busy);
  const map = { ...w.bundle.map, provinces: w.bundle.map.provinces.toReversed() };
  const turned = { ...w.bundle, map };
  const { state } = fromSave(turned, text);
  const last = map.provinces.length - 1;
  expect(state!.owner).toEqual(busy.owner.toReversed());
  expect(state!.corps.map((corps) => last - corps.at)).toEqual(busy.corps.map((corps) => corps.at));
  expect(state!.factions.map((faction) => last - faction.capital)).toEqual(busy.factions.map((faction) => faction.capital));
  expect(state!.wars.map((war) => war.stakes.map((stake) => last - stake.capital))).toEqual(busy.wars.map((war) => war.stakes.map((stake) => stake.capital)));
  expect(JSON.parse(toSave(turned, state!))).toEqual(JSON.parse(text));
  expect(runTurn({ ...w, bundle: turned, graph: buildGraph(map) }, state!).state.turn).toBe(busy.turn + 1);
});

describe('files that cannot be opened', () => {
  test('cut off or not a save at all', () => {
    const text = toSave(w.bundle, busy);
    for (const bad of ['', 'null', '[]', '{}', '"x"', text.slice(0, text.length / 2)]) expect(fromSave(w.bundle, bad)).toEqual({ state: null, problem: 'broken' });
  });

  test('every part is needed', () => {
    // Older games do not have these.
    const added = ['annexations', 'calls', 'parleys', 'renewals', 'consents', 'ballots', 'boons', 'story', 'history', 'autoRepair'];
    for (const key of Object.keys(JSON.parse(toSave(w.bundle, busy))).filter((one) => !added.includes(one))) {
      expect([key, fromSave(w.bundle, edited((file) => delete file[key])).problem]).toEqual([key, 'broken']);
    }
  });

  test('values that would break the game later', () => {
    const wrong: ((file: any) => void)[] = [
      (file) => (file.corps[0].faction = 'khong-co'), (file) => (file.corps[0].units[0].men = -5),
      (file) => (file.corps[0].units[0].men = 'nhiều'), (file) => (file.corps[0].units = []), (file) => (file.corps[0].wins = -1), (file) => (file.corps[0].wins = 'x'),
      (file) => (file.corps[1].id = file.corps[0].id), (file) => (file.nextCorpsId = 1), (file) => (file.corps[0].order = { type: 'fly' }),
      (file) => (file.corps[0].at = 5), (file) => (file.corps[0].order = { type: 'defend' }, file.corps[0].engaged = true),
      (file) => (file.player = 'khong-co'), (file) => (file.difficulty = 'x'), (file) => (file.factions[1].id = file.factions[0].id), (file) => (file.turn = 0),
      (file) => ((Object.values(file.provinces)[0] as any).peak = 1), (file) => (file.corps[0].homes = {}), (file) => (file.corps[0].homes = { 'hoa-lu': 0 }), (file) => (file.corps[0].homes = { 'hoa-lu': 1e308 }), (file) => (file.corps[0].homes = { 'hoa-lu': -1, 'chu-dien': 5 }), (file) => (file.factions[0].debt = -1), (file) => (file.factions[1].money = 1.5), (file) => delete file.factions[1].money, (file) => (file.wars[0].stakes = []), (file) => (file.wars[0].sides[1] = file.wars[0].sides[0]), (file) => (file.outcome = 'x'),
      (file) => (file.opinions[0].value = 101), (file) => (file.efforts[0].kind = 'x'), (file) => (file.efforts[0].to = file.efforts[0].from),
      ...[{ left: 5 }, { left: 0 }, { left: 1.5 }, { turns: 0 }, { paid: -1 }].map((bad) => (file: any) => void Object.assign(Object.values<any>(file.provinces)[1].work, bad)),
      (file) => ((Object.values(file.provinces)[0] as any).owner = 'khong-co'), (file) => ((Object.values(file.provinces)[0] as any).wall = 'x'),
    ];
    wrong.forEach((change, i) => expect([i, fromSave(w.bundle, edited(change)).problem]).toEqual([i, 'broken']));
  });

  test('things the packs no longer have, or have since', () => {
    const changed: ((file: any) => void)[] = [
      (file) => (file.corps[0].at = 'khong-co'), (file) => (file.corps[0].homes = { 'khong-co': 5 }), (file) => (file.corps[0].order = { type: 'attack', to: 'khong-co' }), (file) => (file.corps[0].units[0].class = 'khong-co'),
      (file) => (file.factions[0].culture = 'khong-co'), (file) => (file.provinces['khong-co'] = Object.values(file.provinces)[0]),
      (file) => delete file.provinces[Object.keys(file.provinces)[0]!], (file) => ((Object.values(file.provinces)[0] as any).buildings = ['khong-co']), (file) => ((Object.values(file.provinces)[1] as any).work.building = 'khong-co'),
    ];
    changed.forEach((change, i) => expect([i, fromSave(w.bundle, edited(change)).problem]).toEqual([i, 'packs']));
    // Damage that no pack explains counts more.
    expect(fromSave(w.bundle, edited((file) => { file.corps[0].at = 'khong-co'; file.turn = 0; })).problem).toBe('broken');
  });

  test('another version, another campaign or other packs', () => {
    expect(fromSave(w.bundle, edited((file) => (file.format = 2)))).toEqual({ state: null, problem: 'version' });
    expect(fromSave(other.bundle, toSave(w.bundle, busy))).toEqual({ state: null, problem: 'packs' });
    for (const pack of ['map', 'rules', 'units', 'symbols']) expect(fromSave(w.bundle, edited((file) => (file.packs[pack] = 'khac'))).problem).toBe('packs');
  });
});

test('what the war has done to a province is saved; older games know nothing of it', () => {
  expect(fromSave(w.bundle, toSave(w.bundle, busy)).state?.scars).toEqual(busy.scars);
  const { state, problem } = fromSave(w.bundle, edited((file) => { for (const row of Object.values<any>(file.provinces)) delete row.scar; }));
  expect([problem, state?.scars]).toEqual([null, busy.scars.map(() => 0)]);
  for (const wrong of [3, -1, 0.5, 'x', null]) expect([wrong, fromSave(w.bundle, edited((file) => { file.provinces['hoa-lu'].scar = wrong; })).problem]).toEqual([wrong, 'broken']);
});

test('advantages are saved; older games have none, and one that is gone is forgotten', () => {
  const rich = startGame(w, { player: 'dinh-bo-linh', difficulty: 'normal', seed: 1, boons: ['port', 'port', 'calm'], story: [{ story: 'parents', option: 'fisher' }, { story: 'gone', option: 'a' }] });
  expect(fromSave(w.bundle, toSave(w.bundle, rich)).state).toEqual(rich);
  expect(fromSave(w.bundle, edited((file) => { delete file.boons; delete file.story; })).state).toMatchObject({ boons: [], story: [] });
  const { state, problem } = fromSave(w.bundle, edited((file) => { file.boons = ['calm', 'gone']; }));
  expect([problem, state?.boons]).toEqual([null, ['calm']]);
  expect(fromSave(w.bundle, edited((file) => { file.boons = [7]; })).problem).toBe('broken');
  expect(fromSave(w.bundle, edited((file) => { file.story = [{ story: 'parents' }]; })).problem).toBe('broken');
});

test('who owned what is saved by id; an older game begins its history where it is opened', () => {
  const s = structuredClone(busy);
  changeHands(s, 3, { owner: s.owner[3] === 1 ? 2 : 1 });
  changeHands(s, 5, { owner: 0, how: 'joined' });
  expect(fromSave(w.bundle, toSave(w.bundle, s)).state?.history).toEqual(s.history);
  expect(s.history.changes.length).toBeGreaterThanOrEqual(2);
  expect(JSON.parse(toSave(w.bundle, s)).history.changes.at(-1)).toEqual({ turn: s.turn, province: w.bundle.map.provinces[5]?.id, owner: null, how: 'joined' });
  const { state } = fromSave(w.bundle, edited((file) => { delete file.history; }));
  expect(state?.history).toEqual({ since: busy.turn, first: busy.owner, changes: [] });
  for (const wrong of [{ owner: 'gone' }, { how: 'found' }, { turn: 0 }, { turn: 99_999 }]) {
    const bad = { turn: 1, province: 'hoa-lu', owner: null, how: 'taken', ...wrong };
    expect([wrong, fromSave(w.bundle, edited((file) => { file.history.changes = [bad]; })).problem]).toEqual([wrong, 'broken']);
  }
  // As everywhere else, a province the map does not have is the fault of the packs.
  expect(fromSave(w.bundle, edited((file) => { file.history.changes = [{ turn: 1, province: 'gone', owner: null, how: 'taken' }]; })).problem).toBe('packs');
});

describe('wars of older games', () => {
  /** The file as it was when every ally was drawn into a war. */
  const old = (change: (s: GameState) => void) => {
    const s = structuredClone(busy);
    s.alliances = [{ sides: [0, 7], until: 30, since: 3 }];
    change(s);
    const file = JSON.parse(toSave(w.bundle, s));
    for (const war of file.wars) {
      delete war.helpers;
      delete war.quiet;
      for (const stake of war.stakes) delete stake.killedBy;
    }
    const { state, problem } = fromSave(w.bundle, JSON.stringify(file));
    expect(problem).toBeNull();
    return { s, war: state!.wars.find(({ sides }) => sides.includes(0) && sides.includes(4))! };
  };
  const side = (war: GameState['wars'][number], of: number) => war.helpers[war.sides.indexOf(of)];

  test('whoever fought as an ally becomes a helper, and what was won so far counts for the main country', () => {
    const { s, war } = old(() => {});
    const men = s.corps.reduce((sum, corps) => (corps.faction === 7 ? sum + menOf(corps) : sum), 0);
    expect([side(war, 0), side(war, 4), war.quiet, war.stakes.map(({ killedBy }) => killedBy)]).toEqual([[{ faction: 7, men, lost: 0, against: 0 }], [], [0, 0], [{}, {}]]);
  });

  test('an ally with a war of its own against the same enemy helps nobody', () => {
    const { war } = old((s) => { s.wars.push({ ...structuredClone(s.wars.find(({ sides }) => sides.includes(0) && sides.includes(4))!), sides: [7, 4] }); });
    expect(war.helpers).toEqual([[], []]);
  });

  test('an ally with a truce, or allied with both, did not fight', () => {
    expect(side(old((s) => { s.truces.push({ sides: [7, 4], until: 40 }); }).war, 0)).toEqual([]);
    const both = old((s) => { s.alliances.push({ sides: [4, 7], until: 40, since: 3 }); }).war;
    expect(both.helpers).toEqual([[], []]);
  });
});

test('the king and the flag of a country of one\'s own are kept', () => {
  const own = { king: '<b>& Lê Thành', flag: { design: 'frame', emblem: null, second: '#f3c64f', ink: '#fff6df' } };
  const withOwn = structuredClone(busy);
  Object.assign(withOwn.factions[0]!, own);
  expect(fromSave(w.bundle, toSave(w.bundle, withOwn)).state).toEqual(withOwn);
  expect(fromSave(w.bundle, toSave(w.bundle, busy)).state?.factions[0]).toEqual(busy.factions[0]);
  const readWith = (change: (flag: any) => void) => fromSave(w.bundle, edited((file) => { Object.assign(file.factions[0], structuredClone(own)); change(file.factions[0]); })).problem;
  expect(readWith(() => {})).toBeNull();
  const wrong: ((faction: any) => void)[] = [(one) => (one.king = 7), (one) => (one.flag.second = 'red'), (one) => (one.flag.ink = '#12'), (one) => (one.flag.design = null), (one) => (one.flag.emblem = 3), (one) => (one.flag = 'sun')];
  wrong.forEach((change, i) => expect([i, readWith(change)]).toEqual([i, 'broken']));
});
