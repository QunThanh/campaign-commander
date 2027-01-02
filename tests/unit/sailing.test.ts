import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { applyCommand, orderProblem } from '../../src/core/commands.ts';
import { crossesSea, planOf, routeOf, voyageOf } from '../../src/core/march.ts';
import { fromSave, toSave } from '../../src/core/save.ts';
import type { World } from '../../src/core/rules.ts';
import { startGame } from '../../src/core/setup.ts';
import { runTurn } from '../../src/core/turn.ts';
import type { GameState, Order } from '../../src/core/state.ts';
import { targetsOf } from '../../src/core/targets.ts';
import { landOnly, LUOC_DO, realWorlds, SU_CHEP } from '../helpers/realWorld.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

/**
 * Fingerprints of games over 40 turns, taken with the rules of 2026-12-27 (inflation, debt, paid repairs, sieges that wear down the defenders),
 * with peace as it is made since 2026-12-31 (payments for occupied land, terms),
 * and with lords that weigh each other up before they provoke or fight, and gather their corps.
 * They tell when a change that was not meant to touch the rules does. Take them anew only after a change of the rules that was wanted.
 */
const BEFORE: [string, number, string][] = [
  [SU_CHEP, 1, '3a37eb27625fb4142dcd735963a56c8f5c6d215f50d1a55962ce89764f214513'],
  [SU_CHEP, 2, 'd270f37d3f1a7b48e7060ecb514e7608872bd3feb41983dfae908b618b3971a9'],
  [SU_CHEP, 3, '7ca3b9037b664cb37a0ee7959941f6233ed753d1fbf0c97ff7e1cf0f2a49fe11'],
  [LUOC_DO, 1, 'ad8acfa1352fd5a08792e36332a7f8920280cca97aaf02d6d07609f5881435b7'],
  [LUOC_DO, 2, 'ceac9ea93604f2189881a3f7728a8755a408cb412ebfc988df452bb56ed907f9'],
  [LUOC_DO, 3, '38e512e3db4248d7b1d5a9ce1e6c79d202fe782c07328895d0150bf5902e8991'],
];
/** A saved game without what came after the fingerprints were taken. */
const withoutLater = (text: string): string => {
  const { annexations: _, consents: _consents, ballots: _ballots, boons: _boons, story: _story, history: _history, renewals: _renewals, calls: _calls, parleys: _parleys, ...file } = JSON.parse(text);
  const provinces = Object.fromEntries(Object.entries<any>(file.provinces).map(([id, { pledge: _pledge, scar: _scar, ...row }]) => [id, row]));
  // Offers had no terms then, and another name.
  const rows = Object.fromEntries(Object.entries<any>(file).map(([key, value]) => (key === 'peaceOffers' ? ['ceasefireOffers', value.map(({ from }: any) => from)] : [key, value])));
  const wars = file.wars.map(({ helpers: _helpers, quiet: _quiet, ...war }: any) => ({ ...war, stakes: war.stakes.map(({ killedBy: _killedBy, ...stake }: any) => stake) }));
  return JSON.stringify({ ...rows, wars, provinces, factions: file.factions.map(({ lord: _lord, restless: _restless, tickets: _tickets, sworn: _sworn, tyranny: _tyranny, ...rest }: any) => rest) });
};
/** Rules under which nobody can win anybody over, build what came later or be resented, as it was then: no alliances, prices nobody can pay, and land that is content with whoever takes it. Tickets never run out. */
const withoutCourt = (w: World): World => {
  const { balance } = w.bundle;
  const { truong: _school, ...construction } = balance.construction;
  const buildable = balance.buildable.filter((id) => Object.hasOwn(construction, id));
  return { ...w, bundle: { ...w.bundle, balance: { ...balance, construction, buildable, tyranny: null, peace: { ...balance.peace, wearyPerTurn: 0 }, maxAllies: 0, stability: { ...balance.stability, ceded: 100, fought: 100, stormed: 100 }, tickets: { ...balance.tickets, start: 1e6 }, vassals: { ...balance.vassals, annexAt: -101, annexPerPoint: 1e12 } } } };
};
test('a map without a sea plays exactly as before', async () => {
  const worlds = await realWorlds();
  const found = BEFORE.map(([id, seed]) => {
    const w = withoutCourt(landOnly(worlds[id]!));
    let s = startGame(w, { player: 'dinh-bo-linh', difficulty: 'normal', seed });
    for (let turn = 0; turn < 40; turn++) s = runTurn(w, s).state;
    return [id, seed, createHash('sha256').update(withoutLater(toSave(w.bundle, s))).digest('hex')];
  });
  expect(found).toEqual(BEFORE);
}, 60_000);

/** Two coasts without a way between them by land, and a country far away so that nobody has won yet: inland-port on this side of the bay and the gulf, beach-hill on the other. */
const coast = (more: Partial<Setup> = {}): TestGame => testGame({
  links: 'inland-port beach-hill far', factions: { me: 'port inland beach hill', other: 'far' }, seas: 'bay gulf', seaLinks: 'port-bay bay-gulf gulf-beach', buildings: { port: ['port'] }, ...more,
});
const invasion = (more: Partial<Setup> = {}) => coast({ factions: { me: 'port inland', foe: 'beach hill', other: 'far' }, wars: ['me-foe'], ...more });
const played = ({ w }: TestGame, s: GameState, turns: number): GameState => {
  let now = s;
  for (let turn = 0; turn < turns; turn++) now = runTurn(w, now).state;
  return now;
};
const go = ({ p }: TestGame, type: 'move' | 'attack', to: string): Order => ({ type, to: p(to) });
const pathOf = (game: TestGame, from: string, to: string, faction = 'me') => routeOf(game.w, game.s, game.corps(faction, from, 1000), game.p(to));

describe('the way over the sea', () => {
  test('port, bay, gulf, beach take three turns', () => {
    const game = coast();
    const { w, s, p } = game;
    const corps = game.corps('me', 'port', 1000);
    corps.order = go(game, 'move', 'beach');
    expect(planOf(w, s, corps)).toEqual({
      path: ['port', 'bay', 'gulf', 'beach'].map(p), turns: 3,
      stops: [{ at: p('bay'), turn: 1, fight: false }, { at: p('gulf'), turn: 2, fight: false }, { at: p('beach'), turn: 3, fight: false }],
    });
    expect([1, 2, 3].map((turns) => played(game, s, turns).corps[0]!.at)).toEqual(['bay', 'gulf', 'beach'].map(p));
    expect(played(game, s, 3).corps[0]!.order).toBeNull();
  });

  test('cavalry sails no faster, and embarking and landing take a turn of their own', () => {
    const game = coast();
    const { w, s, p } = game;
    const corps = game.corps('me', 'inland', 1000, { class: 'horse' });
    corps.order = go(game, 'move', 'hill');
    expect(w.rules.movement.speed(w, corps)).toBe(2);
    expect(planOf(w, s, corps)?.stops.map(({ at, turn }) => [at, turn])).toEqual([[p('port'), 1], [p('bay'), 2], [p('gulf'), 3], [p('beach'), 4], [p('hill'), 5]]);
    expect([1, 2, 4, 5].map((turns) => played(game, s, turns).corps[0]!.at)).toEqual(['port', 'bay', 'beach', 'hill'].map(p));
  });

  test('nobody embarks without a port that our side holds', () => {
    expect(pathOf(coast({ buildings: {} }), 'port', 'bay')).toBeNull();
    const lost = coast({ factions: { me: 'inland beach hill', foe: 'port' }, wars: ['me-foe'] });
    expect(pathOf(lost, 'port', 'bay')).toBeNull();
    const occupied = coast({ factions: { me: 'port inland', foe: 'beach hill' }, wars: ['me-foe'] });
    occupied.s.occupier[occupied.p('port')] = 2;
    expect(pathOf(occupied, 'port', 'bay')).toBeNull();
    const ally = coast({ factions: { me: 'inland beach hill', friend: 'port' }, alliances: ['me-friend'] });
    expect(pathOf(ally, 'port', 'bay')).toEqual(['port', 'bay'].map(ally.p));
  });

  test('enemy land at the coast can only be the end of the way', () => {
    const game = invasion();
    expect(pathOf(game, 'gulf', 'beach')).toEqual(['gulf', 'beach'].map(game.p));
    expect(pathOf(game, 'gulf', 'hill')).toBeNull();
    const corps = game.corps('me', 'gulf', 1000);
    expect(targetsOf(game.w, game.s, corps, 'attack')).toEqual([game.p('beach')]);
  });

  test('the sea is taken only when it is faster', () => {
    const land = (links: string) => coast({ links: `${links} inland beach-hill`, factions: { me: 'port inland beach hill m n o' } });
    const short = land('port-m m-n n-beach');
    expect(pathOf(short, 'port', 'beach')).toEqual(['port', 'm', 'n', 'beach'].map(short.p));
    const long = land('port-m m-n n-o o-beach');
    expect(pathOf(long, 'port', 'beach')).toEqual(['port', 'bay', 'gulf', 'beach'].map(long.p));
    // Riders need only two turns for the same way by land.
    const rider = long.corps('me', 'port', 1000, { class: 'horse' });
    expect(crossesSea(long.s, routeOf(long.w, long.s, rider, long.p('beach'))!)).toBe(false);
  });

  test('a zone can be the target of a move, never of an attack', () => {
    const game = coast();
    const corps = game.corps('me', 'port', 1000);
    expect(targetsOf(game.w, game.s, corps, 'move')).toEqual(['inland', 'beach', 'hill', 'bay', 'gulf'].map(game.p).sort((a, b) => a - b));
    expect(targetsOf(game.w, game.s, corps, 'attack')).toEqual([]);
    expect(orderProblem(game.w, game.s, corps, go(game, 'move', 'gulf'))).toBeNull();
    expect(orderProblem(game.w, game.s, corps, go(game, 'attack', 'bay'))).toBe('badTarget');
    expect(orderProblem(game.w, game.s, corps, { type: 'move', to: 99 })).toBe('badTarget');
    corps.order = go(game, 'move', 'gulf');
    const after = played(game, game.s, 3).corps[0]!;
    expect([after.at, after.order]).toEqual([game.p('gulf'), null]);
  });

  test('a corps with engines is shipped to land of our side, but attacks nobody', () => {
    const game = coast();
    const corps = game.corps('me', 'port', 1000, { engines: 2 });
    corps.order = go(game, 'move', 'beach');
    expect(played(game, game.s, 3).corps[0]!).toMatchObject({ at: game.p('beach'), engines: 2 });
    const war = invasion();
    expect(orderProblem(war.w, war.s, war.corps('me', 'gulf', 1000, { engines: 2 }), go(war, 'attack', 'beach'))).toBe('hasEngines');
  });

  test('when the coast it was sent to is lost, it stays where it is and takes new orders', () => {
    const lose = (change: (s: GameState) => void) => {
      const game = coast({ factions: { me: 'port inland', friend: 'beach hill', foe: 'far' }, alliances: ['me-friend'], wars: ['friend-foe'] });
      game.corps('me', 'gulf', 1000, { order: go(game, 'move', 'beach') });
      change(game.s);
      const { state, events } = runTurn(game.w, game.s);
      expect(events).toContainEqual({ type: 'orderCancelled', corps: 1, faction: 0, province: game.p('beach') });
      expect(state.corps[0]).toMatchObject({ at: game.p('gulf'), order: null });
      expect(applyCommand(game.w, state, { type: 'order', corps: 1, order: go(game, 'move', 'port') }).problem).toBeNull();
    };
    lose((s) => { s.alliances = []; });
    lose((s) => { s.occupier[2] = 3; });
  });

  test('a voyage is told by its turns, those at sea and what they cost', () => {
    const game = invasion();
    const corps = game.corps('me', 'port', 3000);
    corps.order = go(game, 'attack', 'beach');
    expect(voyageOf(game.w, game.s, corps)).toEqual({ turns: 3, atSea: 2, wages: 420 });
    expect(voyageOf(game.w, game.s, { ...corps, order: go(game, 'move', 'inland') })).toBeNull();
    // Whoever is at sea already is not asked again.
    expect(voyageOf(game.w, game.s, { ...corps, at: game.p('gulf') })).toBeNull();
  });
});

describe('at sea', () => {
  test('wages are twice as high, a camp at the coast or not', () => {
    const game = coast({ buildings: { port: ['port', 'barracks'] } });
    expect(game.w.rules.economy.wage(game.w, game.s, game.corps('me', 'bay', 1000))).toBe(70);
  });

  test('nobody recovers, joins, leaves or fires, but corps split and merge', () => {
    const game = invasion({ buildings: { port: ['port'], beach: ['wall'] } });
    const { w, s } = game;
    const corps = game.corps('me', 'gulf', 1000, { full: 3000, lost: 2000, engines: 1 });
    expect(w.rules.recruit.recovery(w, s, corps)).toBe(0);
    expect(applyCommand(w, s, { type: 'reinforce', corps: 1, kind: 'infantry', men: 10 }).problem).toBe('notYours');
    expect(applyCommand(w, s, { type: 'disband', corps: 1 }).problem).toBe('atSea');
    expect(orderProblem(w, s, corps, { type: 'bombard', to: game.p('beach') })).toBe('tooFar');
    const { state, problem } = applyCommand(w, s, { type: 'split', corps: 1 });
    expect([problem, state.corps.map(({ at }) => at)]).toEqual([null, [game.p('gulf'), game.p('gulf')]]);
    const joined = applyCommand(w, state, { type: 'order', corps: 2, order: { type: 'merge', into: 1 } });
    expect(joined.problem).toBeNull();
    expect(played(game, joined.state, 1).corps).toHaveLength(1);
  });

  test('nobody is cut off or surrounded', () => {
    const game = invasion();
    for (const at of ['bay', 'beach']) game.corps('foe', at, 1000);
    expect(game.w.rules.supply.strain(game.w, game.s, game.corps('me', 'gulf', 1000))).toBeNull();
  });
});

describe('saved games', () => {
  const file = (change: (saved: any) => void = () => {}) => {
    const game = invasion();
    game.corps('me', 'gulf', 1000, { cameFrom: game.p('bay'), order: go(game, 'move', 'bay') });
    const saved = JSON.parse(toSave(game.w.bundle, game.s));
    change(saved);
    return { game, saved, ...fromSave(game.w.bundle, JSON.stringify(saved)) };
  };

  test('a corps at sea opens where it was', () => {
    const { game, saved, state, problem } = file();
    expect(problem).toBeNull();
    expect(state).toEqual(game.s);
    expect(saved.corps[0]).toMatchObject({ at: 'gulf', cameFrom: 'bay', order: { type: 'move', to: 'bay' } });
  });

  test('a zone cannot be attacked, lived in or unknown', () => {
    expect(file((saved) => { saved.corps[0].order = { type: 'attack', to: 'bay' }; }).problem).toBe('broken');
    expect(file((saved) => { saved.corps[0].homes = { bay: 1 }; }).problem).toBe('packs');
    expect(file((saved) => { saved.corps[0].at = 'ocean'; }).problem).toBe('packs');
  });
});
