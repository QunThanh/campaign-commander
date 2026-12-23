import { expect, test } from 'vitest';
import { random, randomIndex } from '../../src/core/random.ts';
import { startGame } from '../../src/core/setup.ts';
import { LORDS, mockup, toMockup } from '../helpers/mockup.ts';
import { realWorlds, SU_CHEP } from '../helpers/realWorld.ts';
import { testGame } from '../helpers/world.ts';

const line = () => testGame({ links: 'home-near near-gap gap-far far-end', factions: { me: 'home near far', enemy: 'end gap' }, wars: ['me-enemy'] });

test('cut off from the capital, a corps loses more each turn, up to 12%', () => {
  const { w, s, corps } = line();
  const c = corps('me', 'far', 1000);
  const losses = [0, 1, 2, 3, 4, 5].map((turns) => { c.cutOffTurns = turns; return Number(w.rules.supply.strain(w, s, c)?.loss.toFixed(6)); });
  expect(losses).toEqual([0.04, 0.06, 0.08, 0.1, 0.12, 0.12]);
  expect(w.rules.supply.strain(w, s, c)).toMatchObject({ cutOff: true, surrounded: false });
});

test('supply runs through occupied and allied land, and reaches one province beyond it', () => {
  const { w, s, p, f, corps } = line();
  const far = corps('me', 'far', 1000);
  s.occupier[p('gap')] = 1;
  expect(w.rules.supply.strain(w, s, far)).toBeNull();
  s.occupier[p('gap')] = 0;
  const raider = corps('me', 'gap', 1000);
  expect(w.rules.supply.strain(w, s, raider)).toBeNull();
  raider.at = p('end');
  s.owner[p('far')] = f('enemy') + 1;
  expect(w.rules.supply.strain(w, s, raider)?.cutOff).toBe(true);

  const allied = testGame({ links: 'home-friend friend-far', factions: { me: 'home far', ally: 'friend' }, alliances: ['me-ally'] });
  expect(allied.w.rules.supply.strain(allied.w, allied.s, allied.corps('me', 'far', 1000))).toBeNull();
});

test('without its capital a country is supplied from its largest remaining area', () => {
  const { w, s, p, f, corps } = testGame({ links: 'cap-a cap-b b-c c-d', factions: { me: 'cap a b c d', enemy: '' }, wars: ['me-enemy'] });
  const [small, large] = [corps('me', 'a', 1000), corps('me', 'd', 1000)];
  s.occupier[p('cap')] = f('enemy') + 1;
  expect([w.rules.supply.strain(w, s, small)?.cutOff, w.rules.supply.strain(w, s, large)]).toEqual([true, null]);
});

test.each([[1, 4, null], [2, 4, 0.06], [2, 5, null], [3, 5, 0.09], [5, 6, 0.12]])('%i of %i neighbours with enemy corps', (enemies, count, loss) => {
  const around = Array.from({ length: count }, (_, i) => `n${i}`);
  const { w, s, corps } = testGame({ links: around.map((id) => `home-${id}`).join(' '), factions: { me: 'home', enemy: around.join(' ') }, wars: ['me-enemy'] });
  const mine = corps('me', 'home', 1000);
  for (const id of around.slice(0, enemies)) corps('enemy', id, 500);
  const strain = w.rules.supply.strain(w, s, mine);
  if (loss === null) return expect(strain).toBeNull();
  expect(strain).toMatchObject({ cutOff: false, surrounded: true });
  expect(strain?.loss).toBeCloseTo(loss, 9);
});

test('cut off and surrounded together cost at most 20%, half with a granary', () => {
  const { w, s, p, corps } = testGame({ links: 'home-x x-far far-a far-b far-c', factions: { me: 'home far', enemy: 'x a b c' }, wars: ['me-enemy'] });
  const mine = corps('me', 'far', 1000, { cutOffTurns: 9 });
  for (const id of ['x', 'a', 'b', 'c']) corps('enemy', id, 500);
  expect(w.rules.supply.strain(w, s, mine)).toEqual({ cutOff: true, surrounded: true, loss: 0.2 });
  s.buildings[p('far')] = ['granary'];
  expect(w.rules.supply.strain(w, s, mine)?.loss).toBeCloseTo(0.1, 9);
});

test('countries that take no part in a war are left alone', () => {
  const { w, s, corps } = testGame({ links: 'home x-gap gap-y', factions: { me: 'home', other: 'x y', third: 'gap' } });
  const mover = corps('other', 'y', 1000);
  expect(w.rules.supply.strain(w, s, mover)).toBeNull();
  s.wars.push({ ...testGame({ links: 'a', factions: { q: 'a', r: '' }, wars: ['q-r'] }).s.wars[0]!, sides: [1, 2] });
  expect(w.rules.supply.strain(w, s, mover)?.cutOff).toBe(true);
});

test('strain matches the mockup on random positions', async () => {
  const w = (await realWorlds())[SU_CHEP]!;
  const mock = mockup('o2');
  const dice = { random: 5 };
  let strained = 0;
  for (let round = 0; round < 40; round++) {
    const s = startGame(w, { player: 'dinh-bo-linh', difficulty: 'normal', seed: round });
    s.corps = s.corps.filter((c) => c.faction < LORDS.length);
    const war = (enemy: number) => ({ sides: [0, enemy] as [number, number], since: 1, stakes: [{ land: {}, capital: 0, landPoints: 0, men: 0, killed: 0 }, { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0 }] as never });
    s.wars = [war(4), war(5)];
    s.alliances = [{ sides: [0, 2], until: 999 }];
    s.owner = s.owner.map((owner) => (owner > LORDS.length ? 0 : random(dice) < 0.2 ? [1, 3, 5, 6][randomIndex(dice, 4)]! : owner));
    for (const c of s.corps) if ([0, 2, 4, 5].includes(c.faction)) { c.at = randomIndex(dice, 52); c.cutOffTurns = randomIndex(dice, 6); }
    // The mockup supplies a lost capital from the largest area as well, but only knows the original seats.
    const game = toMockup(mock, s);
    for (const c of s.corps) {
      const theirs = mock.strain(game.corps.find((twin) => twin.id === c.id)!);
      const ours = w.rules.supply.strain(w, s, c);
      expect(ours ? [ours.cutOff, ours.surrounded] : null).toEqual(theirs ? [theirs.iso, theirs.sg] : null);
      if (!ours || !theirs) continue;
      expect(ours.loss).toBeCloseTo(theirs.p, 9);
      strained++;
    }
  }
  expect(strained).toBeGreaterThan(50);
});

test('a corps at home has room up to its cap, larger on the side of the player', () => {
  const { w, s, p, corps } = testGame({ links: 'a-b b-c c-d', factions: { me: 'a b', ally: 'c', other: 'd' }, alliances: ['me-ally'] });
  const room = (faction: string, at: string, size: number) => w.rules.supply.reinforcement(w, s, corps(faction, at, size));
  expect([room('me', 'a', 1000), room('me', 'a', 9500), room('ally', 'c', 8950), room('other', 'd', 5950), room('other', 'd', 7000)]).toEqual([8000, 0, 50, 50, 0]);
  s.occupier[p('a')] = 3;
  expect(room('me', 'a', 1000)).toBe(0);
});

test('no room for new men while strained, fighting, besieged or away from own land', () => {
  const { w, s, p, corps } = testGame({ links: 'home-front front-x x-far', factions: { me: 'home front far', enemy: 'x' }, wars: ['me-enemy'] });
  const room = (c: ReturnType<typeof corps>) => w.rules.supply.reinforcement(w, s, c);
  const mine = corps('me', 'front', 1000);
  expect(room(mine)).toBe(8000);
  expect(room(corps('me', 'far', 1000))).toBe(0);
  expect(room(corps('me', 'x', 1000))).toBe(0);
  mine.engaged = true;
  expect(room(mine)).toBe(0);
  mine.engaged = false;
  corps('enemy', 'x', 1000, { order: { type: 'attack', to: p('front') }, engaged: true });
  expect(room(mine)).toBe(0);
  expect(room(corps('me', 'home', 1000))).toBe(8000);
});
