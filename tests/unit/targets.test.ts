import { expect, test } from 'vitest';
import { orderProblem } from '../../src/core/commands.ts';
import { oddsOf, targetsOf, type SendAction } from '../../src/core/targets.ts';
import type { Corps } from '../../src/core/state.ts';
import { testGame, type TestGame } from '../helpers/world.ts';

const board = () => testGame({
  links: 'home-open home-walled walled-behind home-friend home-wild home-stranger home-truce stranger-hidden',
  factions: { me: 'home', ally: 'friend', enemy: 'open walled behind', stranger: 'stranger hidden', past: 'truce' },
  buildings: { walled: ['wall'], behind: ['wall'] }, wars: ['me-enemy'], alliances: ['me-ally'],
});
const pastTruce = (g: TestGame) => g.s.truces.push({ sides: [g.f('me'), g.f('past')], until: 9 });
const names = (g: TestGame, corps: Corps, action: SendAction) => targetsOf(g.w, g.s, corps, action).map((i) => g.w.bundle.map.provinces[i]?.id);

test('land of nobody, of enemies and of countries one may declare war on can be attacked', () => {
  const g = board();
  pastTruce(g);
  const corps = g.corps('me', 'home', 1000);
  expect(names(g, corps, 'attack')).toEqual(['open', 'walled', 'behind', 'wild', 'stranger']);
});

test('corps move to own and allied land only', () => {
  const g = board();
  expect(names(g, g.corps('me', 'home', 1000), 'move')).toEqual(['friend']);
  expect(names(g, g.corps('me', 'friend', 1000), 'move')).toEqual(['home']);
});

test('engines reach enemy walls two provinces away', () => {
  const g = board();
  expect(names(g, g.corps('me', 'home', 1000, { engines: 2 }), 'bombard').sort()).toEqual(['behind', 'walled']);
  expect(names(g, g.corps('me', 'home', 1000), 'bombard')).toEqual([]);
});

test('every target is accepted as an order, at most after a declaration of war', () => {
  const g = board();
  pastTruce(g);
  for (const corps of [g.corps('me', 'home', 1000, { engines: 2 }), g.corps('me', 'friend', 1000), g.corps('me', 'open', 1000)]) {
    for (const type of ['attack', 'move', 'bombard'] as const) {
      const targets = targetsOf(g.w, g.s, corps, type);
      const problems = new Set(targets.map((to) => orderProblem(g.w, g.s, corps, { type, to })));
      for (const problem of problems) expect(type === 'attack' ? [null, 'needsWar'] : [null]).toContain(problem);
    }
  }
});

test('a corps in a fight cannot be sent anywhere', () => {
  const g = board();
  const corps = g.corps('me', 'home', 1000, { engines: 2, engaged: true });
  expect((['attack', 'move', 'bombard'] as const).flatMap((action) => names(g, corps, action))).toEqual([]);
});

test('the odds are unknown where the defenders are hidden, but never for land of nobody', () => {
  const g = board();
  const corps = g.corps('me', 'home', 1000);
  expect(oddsOf(g.w, g.s, corps, g.p('walled'))).toBeNull();
  expect(oddsOf(g.w, g.s, corps, g.p('hidden'))).toBeNull();
  expect(oddsOf(g.w, g.s, corps, g.p('open'))).toBeGreaterThan(0);
  expect(oddsOf(g.w, g.s, corps, g.p('wild'))).toBeCloseTo(1000 / 600);
});

test('the odds tell nothing about the kinds and orders of enemy soldiers', () => {
  const oddsWith = (units: Corps['units'], order: Corps['order'] = null) => {
    const g = board();
    g.corps('enemy', 'open', 0, { units, order });
    return oddsOf(g.w, g.s, g.corps('me', 'home', 3000), g.p('open'));
  };
  const plain = oddsWith([{ class: 'foot', lag: 0, men: 2000 }]);
  expect(oddsWith([{ class: 'siege', lag: 0, men: 1500 }, { class: 'levy', lag: 2, men: 500 }])).toBe(plain);
  expect(oddsWith([{ class: 'foot', lag: 0, men: 2000 }], { type: 'defend' })).toBe(plain);
  expect(oddsWith([{ class: 'foot', lag: 0, men: 4000 }])).toBeLessThan(plain ?? 0);
});

test('other corps count when they arrive at the same target in the same turn', () => {
  const g = testGame({ links: 'a-b b-c x-b far-a', factions: { me: 'a c x far', enemy: 'b' }, wars: ['me-enemy'] });
  const corps = g.corps('me', 'a', 1000);
  const alone = oddsOf(g.w, g.s, corps, g.p('b')) ?? 0;
  const attack = { order: { type: 'attack', to: g.p('b') } } as const;
  g.corps('me', 'far', 5000, attack);
  g.corps('me', 'x', 5000, { order: { type: 'defend' } });
  expect(oddsOf(g.w, g.s, corps, g.p('b'))).toBe(alone);
  g.corps('me', 'c', 1000, attack);
  // Twice the men, and the bonus for two directions.
  expect(oddsOf(g.w, g.s, corps, g.p('b'))).toBeCloseTo(alone * 2 * 1.05);
});

test('asking for the odds leaves the state alone', () => {
  const g = board();
  g.corps('enemy', 'open', 1000, { class: 'horse', order: { type: 'defend' } });
  const corps = g.corps('me', 'home', 1000);
  const before = structuredClone(g.s);
  oddsOf(g.w, g.s, corps, g.p('open'));
  expect(g.s).toEqual(before);
});

test('20 men or fewer cannot attack, but can still move', () => {
  const g = board();
  const [few, enough] = [g.corps('me', 'home', 20), g.corps('me', 'home', 21)];
  expect(orderProblem(g.w, g.s, few, { type: 'attack', to: g.p('open') })).toBe('tooFewToAttack');
  expect(orderProblem(g.w, g.s, enough, { type: 'attack', to: g.p('open') })).toBeNull();
  expect(names(g, few, 'attack')).toEqual([]);
  expect(names(g, few, 'move')).toEqual(['friend']);
});
