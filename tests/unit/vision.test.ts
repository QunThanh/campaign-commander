import { expect, test } from 'vitest';
import { testGame } from '../helpers/world.ts';

const game = () => testGame({
  links: 'home-open home-walled home-second second-behind friend-far friend-hidden ',
  factions: { me: 'home second', ally: 'friend', enemy: 'open walled behind far hidden' },
  buildings: { walled: ['wall'], behind: ['wall'], hidden: ['wall'] }, wars: ['me-enemy'], alliances: ['me-ally'],
});

test('own and allied land is seen in full', () => {
  const { w, s, p } = game();
  expect(['home', 'friend'].map((id) => w.rules.vision.sees(w, s, 0, p(id)))).toEqual(['all', 'all']);
});

test('next to own land only totals are seen, and only without a standing wall', () => {
  const { w, s, p } = game();
  const sees = (id: string) => w.rules.vision.sees(w, s, 0, p(id));
  expect([sees('open'), sees('walled')]).toEqual(['total', 'nothing']);
  s.wall[p('walled')] = 0;
  expect(sees('walled')).toBe('total');
});

test('a tower sees behind walls next to it, from own land only', () => {
  const { w, s, p } = game();
  const sees = (id: string) => w.rules.vision.sees(w, s, 0, p(id));
  s.buildings[p('home')] = ['tower'];
  expect([sees('walled'), sees('behind')]).toEqual(['total', 'nothing']);
  s.buildings[p('friend')] = ['tower'];
  expect([sees('hidden'), sees('far')]).toEqual(['nothing', 'nothing']);
});

test('attacking a walled province does not reveal it', () => {
  const { w, s, p, corps } = game();
  corps('me', 'home', 5000, { order: { type: 'attack', to: p('walled') }, engaged: true });
  expect(w.rules.vision.sees(w, s, 0, p('walled'))).toBe('nothing');
});
