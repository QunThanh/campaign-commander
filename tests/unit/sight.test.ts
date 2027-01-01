import { expect, test } from 'vitest';
import { sightOf } from '../../src/core/sight.ts';
import { testGame } from '../helpers/world.ts';

const ALL = ['city', 'wall', 'barracks', 'market'];
const OUTSIDE = ['city', 'wall'];
const board = () => {
  const ids = ['own', 'ally', 'vassal', 'foe', 'third', 'wild', 'taken', 'won'];
  const game = testGame({
    links: 'own-ally ally-vassal vassal-foe foe-third third-wild wild-taken taken-won',
    factions: { me: 'own taken', friend: 'ally', sworn: 'vassal', enemy: 'foe won', other: 'third' },
    buildings: Object.fromEntries(ids.map((id) => [id, ALL])), wars: ['me-enemy'], alliances: ['me-friend'], vassals: ['me-sworn'],
  });
  game.s.occupier[game.p('taken')] = game.f('enemy') + 1;
  game.s.occupier[game.p('won')] = game.f('me') + 1;
  return game;
};
const known = ({ w, s, p, f }: ReturnType<typeof board>, id: string) => sightOf(w, s, f('me')).knownBuildings(p(id));

test.each(['own', 'ally', 'vassal', 'taken', 'won'])('everything that stands in %s is known', (id) => {
  const game = board();
  expect(known(game, id)).toEqual(ALL);
  expect(sightOf(game.w, game.s, 0).knowsTown(game.p(id))).toBe(true);
});

test.each(['foe', 'third', 'wild'])('of %s only the town itself and what stands outside of it is known', (id) => {
  const game = board();
  expect(known(game, id)).toEqual(OUTSIDE);
  expect(sightOf(game.w, game.s, 0).knowsTown(game.p(id))).toBe(false);
});

test('what old saves still hold is not told either, and a place that is none has nothing', () => {
  const game = board();
  game.s.buildings[game.p('foe')]?.push('granary');
  expect(known(game, 'foe')).toEqual(OUTSIDE);
  expect(sightOf(game.w, game.s, 0).knownBuildings(999)).toEqual([]);
});
