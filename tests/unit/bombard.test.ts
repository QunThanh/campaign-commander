import { describe, expect, test } from 'vitest';
import { applyCommand } from '../../src/core/commands.ts';
import { bombardTargets } from '../../src/core/bombard.ts';
import { fromSave, toSave } from '../../src/core/save.ts';
import { changeHands, menOf, type Corps, type GameState, type TurnEvent } from '../../src/core/state.ts';
import { targetsOf } from '../../src/core/targets.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type Setup } from '../helpers/world.ts';

/** Engines and the infantry that works them, 500 men for each. */
const train = (engines: number, men = 500 * engines) => ({ engines, units: [{ class: 'foot', lag: 0, men }] });
/** near and far belong to the enemy and have walls; beyond is three provinces away. */
const board = (more: Partial<Setup> = {}) => testGame({
  links: 'home-near near-far far-beyond home-friend home-wild', factions: { me: 'home', enemy: 'near far beyond', other: 'friend' },
  buildings: { near: ['wall'], far: ['wall'], beyond: ['wall'], friend: ['wall'], home: ['wall'] }, wars: ['me-enemy'], ...more,
});
type Game = ReturnType<typeof board>;
const shell = (game: Game, corps: Corps, to: string) => applyCommand(game.w, game.s, { type: 'order', corps: corps.id, order: { type: 'bombard', to: game.p(to) } });
const ofType = <T extends TurnEvent['type']>(events: TurnEvent[], type: T) => events.filter((e): e is Extract<TurnEvent, { type: T }> => e.type === type);
const find = (s: GameState, corps: Corps) => s.corps.find((c) => c.id === corps.id);

describe('ordering a bombardment', () => {
  test('reaches one and two provinces, only enemy land with a wall', () => {
    const game = board();
    const mine = game.corps('me', 'home', 0, train(1));
    expect(['near', 'far', 'beyond', 'friend', 'wild', 'home'].map((to) => shell(game, mine, to).problem)).toEqual([null, null, 'tooFar', 'needsWar', 'needsWar', 'friendly']);
    expect(applyCommand(game.w, game.s, { type: 'order', corps: mine.id, order: { type: 'bombard', to: 99 } }).problem).toBe('badTarget');
    expect(bombardTargets(game.w, game.s, mine)).toEqual([game.p('near'), game.p('far')]);
    game.s.wall[game.p('near')] = 0;
    expect(shell(game, mine, 'near').problem).toBe('noWall');
  });

  test('needs no road: neutral land may lie between', () => {
    const game = testGame({ links: 'home-third third-target', factions: { me: 'home', third: 'third', enemy: 'target' }, buildings: { target: ['wall'] }, wars: ['me-enemy'] });
    expect(shell(game, game.corps('me', 'home', 0, train(1)), 'target').problem).toBeNull();
  });

  test('needs an engine and 500 men to work it', () => {
    const game = board();
    expect(shell(game, game.corps('me', 'home', 0, train(1, 499)), 'near').problem).toBe('noSiege');
    expect(shell(game, game.corps('me', 'home', 5000), 'near').problem).toBe('noSiege');
  });
});

describe('a turn of bombardment', () => {
  const order = { type: 'bombard', to: 1 };
  const firing = (game: Game, at: string, to: string, faction = 'me', engines = 3, men = 1500) => game.corps(faction, at, 0, { ...train(engines, men), order: { type: 'bombard', to: game.p(to) } });

  test('wears down the wall and those behind it; whoever fires loses nobody, moves nowhere and is not locked', () => {
    const game = board();
    const mine = firing(game, 'home', 'far');
    const guard = game.corps('enemy', 'far', 4000);
    game.s.repairing[game.p('far')] = true;
    const { state, events } = runTurn(game.w, game.s);
    expect(state.wall[game.p('far')]).toBe(85);
    expect(ofType(events, 'bombarded')).toEqual([{ type: 'bombarded', province: game.p('far'), by: 0, holder: 1, factions: expect.arrayContaining([0, 1]), damage: 15, wall: 85, share: expect.closeTo(0.0225, 9), men: 90, own: 0, militia: 38 }]);
    expect(find(state, mine)).toMatchObject({ at: game.p('home'), engaged: false, order: { type: 'bombard', to: game.p('far') } });
    expect([menOf(find(state, mine)!), find(state, mine)?.engines]).toEqual([1500, 3]);
    expect([menOf(find(state, guard)!), find(state, guard)?.lost]).toEqual([3910, 90]);
    expect(state.militiaLost[game.p('far')]).toBeCloseTo(0.075, 9);
    expect(state.occupier.every((holder) => holder === 0)).toBe(true);
    expect(runTurn(game.w, state).state.wall[game.p('far')]).toBe(70);
  });

  test('a province loses at most 45 a turn', () => {
    const game = board();
    for (let i = 0; i < 4; i++) firing(game, 'home', 'near');
    expect(runTurn(game.w, game.s).state.wall[game.p('near')]).toBe(55);
  });

  test('a whole wall costs about 15% of the men and half of the militia', () => {
    const game = board();
    for (let i = 0; i < 3; i++) firing(game, 'home', 'far');
    const guard = game.corps('enemy', 'far', 10_000);
    const full = game.w.rules.combat.defencePower(game.w, { ...game.s, wall: game.s.wall.map(() => 0), corps: [] }, game.p('far'));
    let { s } = game;
    while ((s.wall[game.p('far')] ?? 0) > 0) s = runTurn(game.w, s).state;
    expect(menOf(find(s, guard)!) / 10_000).toBeGreaterThan(0.84);
    expect(menOf(find(s, guard)!) / 10_000).toBeLessThan(0.87);
    expect(s.militiaLost[game.p('far')]).toBeCloseTo(0.5, 6);
    expect(game.w.rules.combat.defencePower(game.w, { ...s, corps: [] }, game.p('far'))).toBeCloseTo(full / 2, 3);
  });

  test('never takes the last man', () => {
    const game = board();
    for (let i = 0; i < 4; i++) firing(game, 'home', 'near');
    const guard = game.corps('enemy', 'near', 1);
    const { state, events } = runTurn(game.w, game.s);
    expect(menOf(find(state, guard)!)).toBe(1);
    expect(ofType(events, 'destroyed')).toEqual([]);
  });

  test('nobody recovers under fire; the militia comes back when it is over', () => {
    const game = board();
    const mine = firing(game, 'home', 'far');
    const guard = game.corps('enemy', 'far', 5, { full: 5000, lost: 2000 });
    game.s.militiaLost[game.p('far')] = 0.3;
    game.s.militiaLost[game.p('beyond')] = 0.04;
    const { state } = runTurn(game.w, game.s);
    expect(menOf(find(state, guard)!)).toBe(5);
    expect(state.militiaLost[game.p('far')]).toBeCloseTo(0.375, 9);
    expect(state.militiaLost[game.p('beyond')]).toBe(0);
    find(state, mine)!.order = null;
    const quiet = runTurn(game.w, state).state;
    expect(menOf(find(quiet, guard)!)).toBeGreaterThan(5);
    expect(quiet.militiaLost[game.p('far')]).toBeCloseTo(0.275, 9);
  });

  test('counts for the war, and a new holder finds the militia whole', () => {
    const game = board();
    firing(game, 'home', 'far');
    game.corps('enemy', 'far', 4000);
    const { state } = runTurn(game.w, game.s);
    // The points of a war are shown: they must not tell how many are behind the wall.
    expect(state.wars[0]?.stakes[1].killed).toBe(0);
    changeHands(state, game.p('far'), { occupier: 1 });
    expect(state.militiaLost[game.p('far')]).toBe(0);
  });

  test('a guest in a town under fire is told what it lost, a foreign guest is told of to nobody', () => {
    const told = (setup: Partial<Setup>, guest: string, holder: string) => {
      const game = board({ factions: { me: 'home', enemy: 'near', other: 'friend', holder: 'far' }, wars: ['me-enemy'], ...setup });
      game.corps(holder, 'far', 4000);
      game.corps(guest, 'far', 4000);
      firing(game, 'near', 'far', setup.vassals ? 'enemy' : 'me');
      return ofType(runTurn(game.w, game.s).events, 'bombarded')[0];
    };
    // My men stand in the town of my vassal.
    expect(told({ vassals: ['me-holder'] }, 'me', 'holder')).toMatchObject({ factions: expect.arrayContaining([0, 1, 3]), men: 180, own: 90 });
    // The enemy's ally is one of those hidden behind the wall.
    expect(told({ factions: { me: 'home near', other: 'friend', guest: 'beyond', holder: 'far' }, wars: ['me-holder'], alliances: ['guest-holder'] }, 'guest', 'holder')?.factions.toSorted()).toEqual([0, 3]);
  });

  test('knows at once when an assault breaks the wall or takes the town', () => {
    const after = (men: number, guards: number) => {
      const game = board();
      const mine = firing(game, 'home', 'near', 'me', 1, 500);
      game.s.wall[game.p('near')] = 7;
      game.corps('enemy', 'near', guards);
      game.corps('me', 'home', men, { order: { type: 'attack', to: game.p('near') } });
      const { state, events } = runTurn(game.w, game.s);
      expect(ofType(events, 'orderCancelled')).toEqual([]);
      return [state.wall[game.p('near')], state.occupier[game.p('near')], find(state, mine)?.order];
    };
    expect(after(6000, 20_000)).toEqual([0, 0, { ...order, waits: true }]);
    expect(after(60_000, 1000)).toEqual([0, 1, null]);
  });

  test('waits when the wall is down', () => {
    const game = board();
    const mine = firing(game, 'home', 'near');
    game.s.wall[game.p('near')] = 10;
    const { state, events } = runTurn(game.w, game.s);
    expect(state.wall[game.p('near')]).toBe(0);
    expect(ofType(events, 'bombarded')).toMatchObject([{ damage: 10, wall: 0 }]);
    expect(find(state, mine)?.order).toEqual({ type: 'bombard', to: game.p('near'), waits: true });
    expect(ofType(events, 'orderCancelled')).toEqual([]);
  });

  test('waits as well when others have brought the wall down', () => {
    const game = board();
    const mine = firing(game, 'home', 'near');
    game.s.wall[game.p('near')] = 0;
    const { state, events } = runTurn(game.w, game.s);
    expect(find(state, mine)?.order).toEqual({ type: 'bombard', to: game.p('near'), waits: true });
    expect([...ofType(events, 'orderCancelled'), ...ofType(events, 'bombarded')]).toEqual([]);
  });

  /** One turn with a corps that waits for the wall of near, which has as many points as given. */
  const waiting = (wall: number, change: (game: Game) => void = () => {}, men = 1500) => {
    const game = board();
    const mine = game.corps('me', 'home', 0, { ...train(3, men), order: { type: 'bombard', to: game.p('near'), waits: true } });
    game.s.wall[game.p('near')] = wall;
    change(game);
    const { state, events } = runTurn(game.w, game.s);
    return { order: find(state, mine)?.order, shots: ofType(events, 'bombarded').length, cancelled: ofType(events, 'orderCancelled').length };
  };
  test('leaves a wall alone until it is whole again, then fires by itself', () => {
    for (const wall of [0, 25, 75, 99]) expect([wall, waiting(wall)]).toEqual([wall, { order: { ...order, waits: true }, shots: 0, cancelled: 0 }]);
    expect(waiting(100)).toEqual({ order, shots: 1, cancelled: 0 });
  });

  test('fires at a wall under repair when it is told to again', () => {
    const game = board();
    const mine = game.corps('me', 'home', 0, { ...train(3), order: { type: 'bombard', to: game.p('near'), waits: true } });
    game.s.wall[game.p('near')] = 50;
    const { state, problem } = shell(game, mine, 'near');
    expect(problem).toBeNull();
    const after = runTurn(game.w, state).state;
    expect([after.wall[game.p('near')], find(after, mine)?.order]).toEqual([35, order]);
  });

  test('stops waiting in silence when the province is taken, and with a report when it can no longer fire', () => {
    expect(waiting(0, ({ s, p }) => changeHands(s, p('near'), { occupier: 1 }))).toEqual({ order: null, shots: 0, cancelled: 0 });
    expect(waiting(0, ({ s }) => { s.wars = []; })).toEqual({ order: null, shots: 0, cancelled: 1 });
    expect(waiting(0, undefined, 499)).toEqual({ order: null, shots: 0, cancelled: 1 });
  });

  test('is called off and reported when too few men are left for the engines, or the war is over', () => {
    const game = board();
    const mine = firing(game, 'home', 'near', 'me', 3, 499);
    const { state, events } = runTurn(game.w, game.s);
    expect(find(state, mine)?.order).toBeNull();
    expect(state.wall[game.p('near')]).toBe(100);
    expect(ofType(events, 'orderCancelled')).toEqual([{ type: 'orderCancelled', corps: mine.id, faction: 0, province: game.p('near') }]);
    const calm = board({ wars: [] });
    firing(calm, 'home', 'near');
    expect(ofType(runTurn(calm.w, calm.s).events, 'orderCancelled')).toHaveLength(1);
  });

  test('is no direction of a joint attack and softens the wall before the assault', () => {
    const game = board({ links: 'home-near near-side near-far', factions: { me: 'home side', enemy: 'near far', other: '' }, buildings: { near: ['wall'] } });
    firing(game, 'home', 'near');
    game.corps('me', 'side', 1000, { order: { type: 'attack', to: game.p('near') } });
    game.corps('enemy', 'near', 9000);
    const { state, events } = runTurn(game.w, game.s);
    expect(ofType(events, 'assault')).toMatchObject([{ joint: 0, wall: 79 }]);
    expect(state.wall[game.p('near')]).toBe(79);
  });

  test('the order survives a saved game', () => {
    const game = board();
    firing(game, 'home', 'near');
    game.corps('me', 'home', 0, { ...train(1), order: { type: 'bombard', to: game.p('near'), waits: true } });
    game.s.factions = game.s.factions.map((one) => ({ ...one }));
    expect(fromSave(game.w.bundle, toSave(game.w.bundle, game.s)).state).toEqual(game.s);
  });
});

describe('a corps with engines', () => {
  test('works one for every 500 men it has left', () => {
    const { w, s, corps } = board();
    const working = [2000, 1999, 1000, 500, 499, 200].map((men) => w.rules.combat.workingEngines(w, corps('me', 'home', 0, train(4, men))));
    expect(working).toEqual([4, 3, 2, 1, 0, 0]);
    expect(w.rules.combat.workingEngines(w, corps('me', 'home', 9000, { engines: 4 }))).toBe(4);
    expect(w.rules.combat.bombardment(w, s, [corps('me', 'home', 0, train(4)), corps('me', 'home', 0, train(1))])).toBe(25);
  });

  test('never attacks, so that walls cannot cost it any men', () => {
    const game = board();
    const mine = game.corps('me', 'home', 0, train(2, 5000));
    expect(applyCommand(game.w, game.s, { type: 'order', corps: mine.id, order: { type: 'attack', to: game.p('near') } }).problem).toBe('hasEngines');
    expect(targetsOf(game.w, game.s, mine, 'attack')).toEqual([]);
    expect(targetsOf(game.w, game.s, mine, 'bombard')).toHaveLength(2);
  });

  test('gives half of the engines away when it is split, and gathers them when it merges', () => {
    const game = board();
    const mine = game.corps('me', 'home', 0, train(3, 2000));
    game.s = applyCommand(game.w, game.s, { type: 'split', corps: mine.id }).state;
    expect(game.s.corps.map((corps) => [menOf(corps), corps.engines])).toEqual([[1000, 2], [1000, 1]]);
    const [one, two] = game.s.corps;
    game.s = applyCommand(game.w, game.s, { type: 'order', corps: two!.id, order: { type: 'merge', into: one!.id } }).state;
    expect(runTurn(game.w, game.s).state.corps.map((corps) => corps.engines)).toEqual([3]);
  });

  const retreat = (links: string, land: string, men = 299) => {
    const game = testGame({ links, factions: { me: land, enemy: 'x' }, buildings: { x: ['wall'] }, people: { a: 0, b: 0, c: 0, x: 0 }, wars: ['me-enemy'] });
    const mine = game.corps('me', 'a', 0, { ...train(2, men), order: { type: 'bombard', to: game.p('x') } });
    const { state, events } = runTurn(game.w, game.s);
    return { ...game, found: find(state, mine), events };
  };

  test('falls back towards a safe province with less than 300 men, and keeps the engines', () => {
    const { found, p, events } = retreat('x-a x-b a-b a-c', 'a b c');
    expect(found).toMatchObject({ at: p('c'), engines: 2, order: null });
    expect(ofType(events, 'retreated')).toEqual([{ type: 'retreated', corps: found!.id, faction: 0, from: p('a'), to: p('c') }]);
    expect(retreat('x-a a-c', 'a c', 300).found).toMatchObject({ at: 1, engines: 2 });
  });

  test('goes only where it is sent when it has few men', () => {
    const game = testGame({ links: 'x-a x-b a-b b-c c-d', factions: { me: 'a b c d', enemy: 'x' }, people: { a: 0, b: 0, c: 0, d: 0, x: 0 }, wars: ['me-enemy'] });
    const near = game.corps('me', 'a', 0, { ...train(2, 200), order: { type: 'move', to: game.p('b') } });
    const far = game.corps('me', 'a', 0, { ...train(2, 200), order: { type: 'move', to: game.p('d') } });
    const waiting = game.corps('me', 'a', 0, { ...train(2, 200), order: { type: 'move', to: game.p('d') }, resting: true });
    const { state, events } = runTurn(game.w, game.s);
    expect(find(state, near)?.at).toBe(game.p('b'));
    expect(find(state, far)).toMatchObject({ at: game.p('b'), order: { type: 'move', to: game.p('d') } });
    expect(find(state, waiting)).toMatchObject({ at: game.p('a'), order: { type: 'move', to: game.p('d') } });
    expect(ofType(events, 'retreated')).toEqual([]);
  });

  test('stays where it is when nowhere is safer, and is only lost with its last man', () => {
    const { found, p } = retreat('x-a x-b a-b', 'a b', 5);
    expect(found).toMatchObject({ at: p('a'), engines: 2 });
    expect(retreat('x-a a-c', 'a c', 0).found).toBeUndefined();
  });
});

describe('the computer', () => {
  test('never storms with engines, however weak the wall is held', () => {
    const at = (guards: number) => {
      const game = testGame({
        links: 'me-front front-back', factions: { me: 'me', enemy: 'back front' }, buildings: { me: ['wall'] }, wars: ['me-enemy'], thinking: true,
      });
      game.corps('enemy', 'back', 1000);
      const engines = game.corps('enemy', 'front', 0, train(1, 3800));
      if (guards > 0) game.corps('me', 'me', guards);
      let { s } = game;
      const seen = new Set<string>();
      for (let i = 0; i < 8; i++) {
        s = { ...s, random: i * 1000 };
        game.w.rules.ai.orders(game.w, s);
        seen.add(s.corps.find((one) => one.id === engines.id)?.order?.type ?? '');
      }
      return seen;
    };
    expect(at(9000)).toEqual(new Set(['bombard']));
    expect(at(0)).toEqual(new Set(['bombard']));
  });

  test('raises engines when an enemy hides behind walls and it has a forge', () => {
    const game = testGame({ links: 'me-b b-c', factions: { me: 'me', lord: 'b c' }, buildings: { me: ['wall'], b: ['forge'] }, wars: ['me-lord'], thinking: true });
    game.corps('lord', 'b', 1000);
    const { corps, people } = game.s;
    game.s.people = [...people];
    game.s.corps = [...corps];
    game.w.rules.ai.recruit(game.w, game.s);
    expect(game.s.corps.filter((one) => one.engines > 0)).toHaveLength(1);
    Object.assign(game.s, { corps: [...corps], people: [...people] });
    game.s.wars = [];
    game.w.rules.ai.recruit(game.w, game.s);
    expect(game.s.corps.length).toBeGreaterThan(1);
    expect(game.s.corps.every((one) => one.engines === 0)).toBe(true);
  });
});
