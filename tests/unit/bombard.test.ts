import { describe, expect, test } from 'vitest';
import { applyCommand } from '../../src/core/commands.ts';
import { bombardTargets } from '../../src/core/bombard.ts';
import { fromSave, toSave } from '../../src/core/save.ts';
import { menOf, type Corps, type GameState, type TurnEvent } from '../../src/core/state.ts';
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
  const firing = (game: Game, at: string, to: string, faction = 'me', engines = 3, men = 1500) => game.corps(faction, at, 0, { ...train(engines, men), order: { type: 'bombard', to: game.p(to) } });

  test('hurts only the wall; nobody moves, dies or gets locked', () => {
    const game = board();
    const mine = firing(game, 'home', 'far');
    const guard = game.corps('enemy', 'far', 3000);
    game.s.repairing[game.p('far')] = true;
    const { state, events } = runTurn(game.w, game.s);
    expect(state.wall[game.p('far')]).toBe(85);
    expect(ofType(events, 'bombarded')).toEqual([{ type: 'bombarded', province: game.p('far'), by: 0, factions: expect.arrayContaining([0]), damage: 15, wall: 85 }]);
    expect(find(state, mine)).toMatchObject({ at: game.p('home'), engaged: false, order: { type: 'bombard', to: game.p('far') } });
    expect([menOf(find(state, mine)!), find(state, mine)?.engines]).toEqual([1500, 3]);
    expect(menOf(find(state, guard)!)).toBeGreaterThanOrEqual(3000);
    expect(state.occupier.every((holder) => holder === 0)).toBe(true);
    expect(runTurn(game.w, state).state.wall[game.p('far')]).toBe(70);
  });

  test('a province loses at most 45 a turn', () => {
    const game = board();
    for (let i = 0; i < 4; i++) firing(game, 'home', 'near');
    expect(runTurn(game.w, game.s).state.wall[game.p('near')]).toBe(55);
  });

  test('ends when the wall is down', () => {
    const game = board();
    const mine = firing(game, 'home', 'near');
    game.s.wall[game.p('near')] = 10;
    const { state, events } = runTurn(game.w, game.s);
    expect(state.wall[game.p('near')]).toBe(0);
    expect(ofType(events, 'bombarded')).toMatchObject([{ damage: 10, wall: 0 }]);
    expect(find(state, mine)?.order).toBeNull();
    expect(ofType(events, 'orderCancelled')).toEqual([]);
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
