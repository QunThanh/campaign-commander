import { describe, expect, test } from 'vitest';
import type { Corps, Order } from '../../src/core/state.ts';
import { planAssaults } from '../../packs/rules/co-ban/lib/assault.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

/** Two ways lead from the capital of a lord to that of its enemy. 2,000 men hold it like 5,250, so 6,038 are needed. */
const board = (more: Partial<Setup> = {}, holders = 2000): TestGame & { guard: Corps } => {
  const game = testGame({ links: 'cap-a cap-b a-goal b-goal goal-x z', factions: { me: 'z', big: 'cap a b', foe: 'goal x' }, wars: ['big-foe'], ...more });
  const guard = game.corps('big', 'cap', 9000);
  if (holders > 0) game.corps('foe', 'goal', holders, { order: { type: 'defend' } });
  return { ...game, guard };
};
/** Orders by corps, without those of the enemy; the guard of the capital has something else to do. */
const plan = ({ w, s, f, guard }: ReturnType<typeof board>): Record<number, Order> => Object.fromEntries(planAssaults(w, s, ({ id, faction }) => id !== guard.id && faction !== f('foe')));

describe('lords at war gather against one province', () => {
  test('those next to it attack together', () => {
    const game = board();
    const [left, right] = [game.corps('big', 'a', 4000), game.corps('big', 'b', 4000)];
    const attack = { type: 'attack', to: game.p('goal') };
    expect(plan(game)).toEqual({ [left.id]: attack, [right.id]: attack });
  });

  test('they wait for those on the way', () => {
    const game = board();
    const [first, late] = [game.corps('big', 'a', 4000), game.corps('big', 'cap', 4000)];
    const orders = plan(game);
    expect(orders[first.id]).toEqual({ type: 'defend' });
    expect(orders[late.id]?.type).toBe('move');
    expect([game.p('a'), game.p('b')]).toContain((orders[late.id] as { to: number }).to);
  });

  test('but not when enough are there already', () => {
    const game = board();
    const [first, late] = [game.corps('big', 'a', 7000), game.corps('big', 'cap', 4000)];
    const orders = plan(game);
    expect([orders[first.id]?.type, orders[late.id]?.type]).toEqual(['attack', 'move']);
  });

  test('the capital comes first, and when that is too strong whatever is easiest', () => {
    const target = (holders: number) => {
      const game = board({ links: 'cap-a cap-b a-goal a-x a-y goal-x x-y z', factions: { me: 'z', big: 'cap a b', foe: 'goal x y' } }, holders);
      game.corps('foe', 'x', 1000, { order: { type: 'defend' } });
      const corps = game.corps('big', 'a', 8000);
      return [plan(game)[corps.id], game.p('goal'), game.p('y')];
    };
    const [weak, goal] = target(2000);
    expect(weak).toEqual({ type: 'attack', to: goal });
    const [strong, , easy] = target(9000);
    expect(strong).toEqual({ type: 'attack', to: easy });
  });

  test('without anything they can take there is no plan', () => {
    const game = board({}, 20_000);
    game.corps('big', 'a', 8000);
    game.corps('big', 'b', 8000);
    game.corps('foe', 'x', 20_000);
    expect(plan(game)).toEqual({});
  });

  test('men who cannot get there are not waited for', () => {
    const game = board({ links: 'cap-a cap-b a-goal b-goal goal-x isle-shore z', factions: { me: 'z', big: 'cap a b isle', foe: 'goal x', far: 'shore' } });
    game.corps('big', 'a', 4000);
    const lost = game.corps('big', 'isle', 4000);
    expect(plan(game)).toEqual({});
    const more = game.corps('big', 'b', 4000);
    const orders = plan(game);
    expect([orders[more.id]?.type, orders[lost.id]]).toEqual(['attack', undefined]);
  });

  test('1.15 times the defence are enough, and nothing below', () => {
    const type = (men: number) => { const game = board(); const corps = game.corps('big', 'a', men); return plan(game)[corps.id]?.type; };
    expect([type(6000), type(6100)]).toEqual([undefined, 'attack']);
  });

  test('a stable of the enemy helps nobody who comes to take it, so that they go where they can win', () => {
    const game = board({ links: 'cap-a cap-b a-goal a-x goal-x z', buildings: { goal: ['stable'] } });
    // Worth 5,805; with that stable it would be 6,966.
    const riders = game.corps('big', 'a', 4300, { class: 'horse' });
    expect(plan(game)).toEqual({ [riders.id]: { type: 'attack', to: game.p('x') } });
  });

  test('those who have to rest are waited for', () => {
    const game = board();
    const [fresh, tired] = [game.corps('big', 'a', 4000), game.corps('big', 'b', 4000, { resting: true })];
    const orders = () => { const found = plan(game); return [found[fresh.id]?.type, found[tired.id]?.type]; };
    expect(orders()).toEqual(['defend', 'defend']);
    tired.resting = false;
    expect(orders()).toEqual(['attack', 'attack']);
  });

  test('from far away a corps is sent as far as it gets in one turn', () => {
    const game = board({ links: 'cap-far far-mid mid-near near-a a-goal goal-x z', factions: { me: 'z', big: 'cap far mid near a', foe: 'goal x' } });
    game.corps('big', 'a', 7000);
    const [foot, horse, close] = [game.corps('big', 'far', 1500), game.corps('big', 'far', 1500, { class: 'horse' }), game.corps('big', 'near', 1500, { class: 'horse' })];
    const orders = plan(game);
    expect([foot, horse, close].map(({ id }) => orders[id])).toEqual(['mid', 'near', 'a'].map((to) => ({ type: 'move', to: game.p(to) })));
  });

  test('when too few can get to the best goal they take the next one', () => {
    const game = board({ links: 'cap-a a-goal goal-x a-x isle-shore z', factions: { me: 'z', big: 'cap a isle', foe: 'goal x', far: 'shore' } });
    const near = game.corps('big', 'a', 4000);
    game.corps('big', 'isle', 4000);
    expect(plan(game)[near.id]).toEqual({ type: 'attack', to: game.p('x') });
  });

  test('nobody gathers by way of the enemy', () => {
    const game = board({ links: 'cap-a a-goal goal-x x-isle z', factions: { me: 'z', big: 'cap a isle', foe: 'goal x' } });
    game.corps('big', 'a', 7000);
    const behind = game.corps('big', 'isle', 1500);
    expect(plan(game)[behind.id]).toBeUndefined();
  });

  test('without a war nobody moves', () => {
    const game = board({ wars: [] });
    game.corps('big', 'a', 9000);
    expect(plan(game)).toEqual({});
  });

  test('the player is an enemy like any other, but plans for itself and its friends', () => {
    const attacked = board({ links: 'cap-a cap-b a-goal b-goal goal-x', factions: { me: 'goal x', big: 'cap a b' }, wars: ['big-me'] }, 0);
    const corps = attacked.corps('big', 'a', 8000);
    expect(plan(attacked)).toEqual({ [corps.id]: { type: 'attack', to: attacked.p('goal') } });
    for (const more of [{ alliances: ['me-big'] }, { vassals: ['me-big'] }]) {
      const friend = board(more);
      friend.corps('big', 'a', 9000);
      expect(plan(friend)).toEqual({});
    }
    const own = board({ factions: { big: 'cap a b', foe: 'goal x', me: 'z' } });
    own.corps('big', 'a', 9000);
    expect(plan(own)).toEqual({});
  });

  test('chieftains stay where they are', () => {
    const game = board({ chieftains: ['big'] });
    game.corps('big', 'a', 9000);
    expect(plan(game)).toEqual({});
  });

  test('an ally that helps gathers its men as well, vassals too', () => {
    const helped = { links: 'cap-goal home-goal goal-x z', factions: { me: 'z', big: 'cap', foe: 'goal x', pal: 'home' } };
    for (const more of [{ alliances: ['big-pal'], helpers: ['big-foe:pal'] }, { vassals: ['big-pal'] }]) {
      const game = board({ ...helped, ...more });
      const corps = game.corps('pal', 'home', 9000);
      expect(plan(game)).toEqual({ [corps.id]: { type: 'attack', to: game.p('goal') } });
    }
    const outside = board({ ...helped, alliances: ['big-pal'] });
    outside.corps('pal', 'home', 9000);
    expect(plan(outside)).toEqual({});
  });
});
