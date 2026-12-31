import { expect, test } from 'vitest';
import { planOf, reachable, routeOf } from '../../src/core/march.ts';
import { startGame } from '../../src/core/setup.ts';
import { LORDS, mockup, toMockup } from '../helpers/mockup.ts';
import { landOnly, realWorlds, SU_CHEP } from '../helpers/realWorld.ts';
import { testGame } from '../helpers/world.ts';

test('a corps rides two provinces only when more than half of it is cavalry and it has no siege engines', () => {
  const { w, corps } = testGame({ links: 'a-b', factions: { me: 'a' } });
  const speed = (foot: number, horse: number, engines = 0) => w.rules.movement.speed(w, corps('me', 'a', foot, {
    units: [{ class: 'foot', lag: 0, men: foot }, { class: 'horse', lag: 0, men: horse }].filter((unit) => unit.men > 0), engines,
  }));
  expect([speed(700, 300), speed(500, 500), speed(499, 501), speed(0, 1000)]).toEqual([1, 1, 2, 2]);
  expect([speed(0, 9000, 1), speed(0, 100, 1)]).toEqual([1, 1]);
});

test('routes match the mockup while fighting one enemy', async () => {
  // The mockup has no sea.
  const w = landOnly((await realWorlds())[SU_CHEP]!);
  const s = startGame(w, { player: 'dinh-bo-linh', difficulty: 'normal', seed: 3 });
  // The mockup knows no chieftains; without them their land is ordinary unowned land.
  s.owner = s.owner.map((owner) => (owner > LORDS.length ? 0 : owner));
  s.corps = s.corps.filter((c) => c.faction < LORDS.length);
  s.wars.push({ sides: [0, LORDS.indexOf('dct')], since: 1, stakes: [{ land: {}, capital: 0, landPoints: 0, men: 0, killed: 0, killedBy: {} }, { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0, killedBy: {} }], helpers: [[], []], quiet: [0, 0] });
  const mock = mockup('o2');
  const game = toMockup(mock, s);
  let compared = 0;
  for (const corps of s.corps.filter((c) => c.faction === 0)) {
    const twin = game.corps.find((c) => c.id === corps.id)!;
    const reached = Object.keys(mock.reach(twin).D).map(Number).filter((to) => to !== corps.at);
    expect(reachable(w, s, corps)).toEqual(reached.sort((a, b) => a - b));
    for (const to of reached) {
      expect(routeOf(w, s, corps, to)).toEqual([...mock.path(twin, to)!]);
      compared++;
    }
  }
  expect(compared).toBeGreaterThan(30);
});

const lands = () => testGame({
  links: 'home-front front-far home-wild wild-back home-chief chief-hill home-lord lord-sea front-taken taken-end',
  factions: { me: 'home', enemy: 'front far taken end', lord: 'lord sea', chief: 'chief hill' }, chieftains: ['chief'], wars: ['me-enemy'],
});

test('occupied and enemy land can be crossed; unowned, chieftain and neutral land can only be a target', () => {
  const { w, s, p, corps } = lands();
  s.occupier[p('taken')] = 1;
  const mine = corps('me', 'home', 1000);
  const ids = (to: string) => routeOf(w, s, mine, p(to))?.map((i) => w.bundle.map.provinces[i]?.id);
  expect(ids('end')).toEqual(['home', 'front', 'taken', 'end']);
  expect([ids('back'), ids('hill'), ids('sea')]).toEqual([undefined, undefined, undefined]);
  expect([ids('wild'), ids('chief'), ids('lord')]).toEqual([['home', 'wild'], ['home', 'chief'], ['home', 'lord']]);
  expect(reachable(w, s, mine)).toEqual(['front', 'far', 'wild', 'chief', 'lord', 'taken', 'end'].map(p).sort((a, b) => a - b));
});

test('a corps on enemy land may attack the province it stands in', () => {
  const { w, s, p, corps } = lands();
  const mine = corps('me', 'front', 1000);
  expect(reachable(w, s, mine)).toContain(p('front'));
  expect(routeOf(w, s, mine, p('front'))).toEqual([p('front')]);
});

test('the player avoids enemies it can see, not hidden ones', () => {
  const { w, s, p, corps } = testGame({ links: 'home-x x-goal home-y y-goal', factions: { me: 'home', enemy: 'goal x y' }, buildings: { x: ['wall'] }, wars: ['me-enemy'] });
  const mine = corps('me', 'home', 1000);
  const via = () => routeOf(w, s, mine, p('goal'))?.[1];
  // Put the goal closer to x, so x is taken unless there is a reason not to.
  w.graph.km = (a, b) => (a === p('x') || b === p('x') ? 1 : 2);
  expect(via()).toBe(p('x'));
  corps('enemy', 'x', 1000);
  expect(via()).toBe(p('x'));
  s.wall[p('x')] = 0;
  expect(via()).toBe(p('y'));
});

test('a plan stops at enemy corps and rests a turn after the fight', () => {
  const { w, s, p, corps } = testGame({ links: 'home-a a-b b-c', factions: { me: 'home', enemy: 'c a b' }, wars: ['me-enemy'] });
  corps('enemy', 'a', 1000);
  const horse = corps('me', 'home', 1000, { class: 'horse', order: { type: 'attack', to: p('c') } });
  expect(planOf(w, s, horse)).toEqual({
    path: ['home', 'a', 'b', 'c'].map(p),
    stops: [{ at: p('a'), turn: 1, fight: true }, { at: p('c'), turn: 3, fight: false }],
    turns: 3,
  });
  horse.resting = true;
  expect(planOf(w, s, horse)?.turns).toBe(4);
  horse.order = { type: 'defend' };
  expect(planOf(w, s, horse)).toBeNull();
});

test('a plan does not give away enemies the player cannot see', () => {
  const { w, s, p, corps } = testGame({ links: 'home-a a-b b-c', factions: { me: 'home', enemy: 'c a b' }, wars: ['me-enemy'] });
  corps('enemy', 'b', 1000);
  const mine = corps('me', 'home', 1000, { order: { type: 'attack', to: p('c') } });
  expect(planOf(w, s, mine)?.stops.map((stop) => stop.fight)).toEqual([false, false, false]);
});
