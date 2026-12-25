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

/** Four zones in a row, ours at the first, an ally at the second and an enemy at the third. */
const sea = () => testGame({
  links: 'mine theirs friend', factions: { me: 'mine', ally: 'friend', enemy: 'theirs' }, wars: ['me-enemy'], alliances: ['me-ally'],
  seas: 'z1 z2 z3 z4', seaLinks: 'mine-z1 z1-z2 z2-z3 z3-z4 friend-z2 theirs-z3',
});
const zonesSeen = ({ w, s, p }: ReturnType<typeof sea>) => ['z1', 'z2', 'z3', 'z4'].filter((id) => {
  const seen = w.rules.vision.sees(w, s, 0, p(id));
  expect(['total', 'nothing']).toContain(seen);
  return seen === 'total';
});

test('at sea we see the zones at our coast, those with our corps and those next to them', () => {
  const game = sea();
  expect(zonesSeen(game)).toEqual(['z1']);
  // What allies see stays with them.
  game.corps('ally', 'z3', 1000);
  expect(zonesSeen(game)).toEqual(['z1']);
  game.corps('me', 'z3', 1000);
  expect(zonesSeen(game)).toEqual(['z1', 'z2', 'z3', 'z4']);
  game.s.corps = [];
  game.corps('me', 'z2', 1000);
  expect(zonesSeen(game)).toEqual(['z1', 'z2', 'z3']);
});

test('land that we occupy shows the zones at its coast', () => {
  const game = sea();
  game.s.occupier[game.p('theirs')] = 1;
  expect(zonesSeen(game)).toEqual(['z1', 'z3']);
});

test('from the sea a corps sees the coast, but not behind walls', () => {
  const game = sea();
  const { w, s, p } = game;
  expect(w.rules.vision.sees(w, s, 0, p('theirs'))).toBe('nothing');
  game.corps('me', 'z3', 1000);
  expect(w.rules.vision.sees(w, s, 0, p('theirs'))).toBe('total');
  s.wall[p('theirs')] = 50;
  expect(w.rules.vision.sees(w, s, 0, p('theirs'))).toBe('nothing');
});
