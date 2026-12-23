import { describe, expect, test } from 'vitest';
import { applyCommand } from '../../src/core/commands.ts';
import { bombardTargets } from '../../src/core/bombard.ts';
import { fromSave, toSave } from '../../src/core/save.ts';
import { menOf, type Corps, type GameState, type TurnEvent } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type Setup } from '../helpers/world.ts';

const train = (siege: number, foot = 1000) => ({ units: [{ class: 'foot', lag: 0, men: foot }, { class: 'siege', lag: 0, men: siege }].filter((unit) => unit.men > 0) });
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
    const mine = game.corps('me', 'home', 0, train(500));
    expect(['near', 'far', 'beyond', 'friend', 'wild', 'home'].map((to) => shell(game, mine, to).problem)).toEqual([null, null, 'tooFar', 'needsWar', 'needsWar', 'friendly']);
    expect(applyCommand(game.w, game.s, { type: 'order', corps: mine.id, order: { type: 'bombard', to: 99 } }).problem).toBe('badTarget');
    expect(bombardTargets(game.w, game.s, mine)).toEqual([game.p('near'), game.p('far')]);
    game.s.wall[game.p('near')] = 0;
    expect(shell(game, mine, 'near').problem).toBe('noWall');
  });

  test('needs no road: neutral land may lie between', () => {
    const game = testGame({ links: 'home-third third-target', factions: { me: 'home', third: 'third', enemy: 'target' }, buildings: { target: ['wall'] }, wars: ['me-enemy'] });
    expect(shell(game, game.corps('me', 'home', 0, train(500)), 'target').problem).toBeNull();
  });

  test('needs 500 siege men', () => {
    const game = board();
    expect(shell(game, game.corps('me', 'home', 0, train(499)), 'near').problem).toBe('noSiege');
    expect(shell(game, game.corps('me', 'home', 5000), 'near').problem).toBe('noSiege');
  });
});

describe('a turn of bombardment', () => {
  const firing = (game: Game, at: string, to: string, faction = 'me', siege = 500) => game.corps(faction, at, 0, { ...train(siege), order: { type: 'bombard', to: game.p(to) } });

  test('hurts only the wall; nobody moves, dies or gets locked', () => {
    const game = board();
    const mine = firing(game, 'home', 'far');
    const guard = game.corps('enemy', 'far', 3000);
    game.s.repairing[game.p('far')] = true;
    const { state, events } = runTurn(game.w, game.s);
    expect(state.wall[game.p('far')]).toBe(85);
    expect(ofType(events, 'bombarded')).toEqual([{ type: 'bombarded', province: game.p('far'), by: 0, factions: expect.arrayContaining([0]), damage: 15, wall: 85 }]);
    expect(find(state, mine)).toMatchObject({ at: game.p('home'), engaged: false, order: { type: 'bombard', to: game.p('far') } });
    expect(menOf(find(state, mine)!)).toBeGreaterThanOrEqual(1500);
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
    const mine = firing(game, 'home', 'near', 'me', 499);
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

describe('the computer', () => {
  test('batters a wall it cannot storm yet, and storms when it can', () => {
    const at = (guards: number) => {
      const game = testGame({
        links: 'me-front front-back', factions: { me: 'me', enemy: 'back front' }, buildings: { me: ['wall'] }, wars: ['me-enemy'], thinking: true,
      });
      game.corps('enemy', 'back', 1000);
      const engines = game.corps('enemy', 'front', 0, train(800, 3000));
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
    expect(at(0).has('bombard')).toBe(true);
  });

  test('raises engines when an enemy hides behind walls', () => {
    const game = testGame({ links: 'me-b b-c', factions: { me: 'me', lord: 'b c' }, buildings: { me: ['wall'] }, wars: ['me-lord'], thinking: true });
    game.corps('lord', 'b', 1000);
    game.s.recruits[game.p('c')] = 1000;
    game.w.rules.ai.recruit(game.w, game.s);
    expect(game.s.corps.at(-1)?.units).toContainEqual({ class: 'siege', lag: 0, men: 800 });
    game.s.recruits[game.p('c')] = 1000;
    game.s.corps.pop();
    game.s.wars = [];
    game.w.rules.ai.recruit(game.w, game.s);
    expect(game.s.corps.at(-1)?.units).toEqual([{ class: 'levy', lag: 0, men: 1000 }]);
  });
});
