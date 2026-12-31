import { describe, expect, test } from 'vitest';
import { random, randomIndex } from '../../src/core/random.ts';
import { startGame } from '../../src/core/setup.ts';
import type { War } from '../../src/core/state.ts';
import { LORDS, mockup, toMockup } from '../helpers/mockup.ts';
import { landOnly, realWorlds, SU_CHEP } from '../helpers/realWorld.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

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

test('land of our own, occupied or allied next door keeps a corps from being surrounded', () => {
  const setup = { links: 'home-land land-x land-y land-z', wars: ['me-enemy'] };
  const occupied = testGame({ ...setup, factions: { me: 'home', enemy: 'x land y z' } });
  occupied.s.occupier[occupied.p('land')] = occupied.f('me') + 1;
  const allied = testGame({ ...setup, factions: { me: 'land', enemy: 'x y z', ally: 'home' }, alliances: ['me-ally'] });
  for (const game of [occupied, allied]) {
    const mine = game.corps('me', 'land', 1000);
    for (const id of ['x', 'y', 'z']) game.corps('enemy', id, 500);
    expect(game.w.rules.supply.strain(game.w, game.s, mine)).toBeNull();
  }
});

test('cut off and surrounded together cost at most 20%', () => {
  const { w, s, corps } = testGame({ links: 'home-x x-far far-a far-b far-c', factions: { me: 'home far', enemy: 'x a b c' }, wars: ['me-enemy'] });
  const mine = corps('me', 'far', 1000, { cutOffTurns: 9 });
  for (const id of ['x', 'a', 'b', 'c']) corps('enemy', id, 500);
  expect(w.rules.supply.strain(w, s, mine)).toEqual({ cutOff: true, surrounded: true, loss: 0.2 });
});

test('countries that take no part in a war are left alone', () => {
  const { w, s, corps } = testGame({ links: 'home x-gap gap-y', factions: { me: 'home', other: 'x y', third: 'gap' } });
  const mover = corps('other', 'y', 1000);
  expect(w.rules.supply.strain(w, s, mover)).toBeNull();
  s.wars.push({ ...testGame({ links: 'a', factions: { q: 'a', r: '' }, wars: ['q-r'] }).s.wars[0]!, sides: [1, 2] });
  expect(w.rules.supply.strain(w, s, mover)?.cutOff).toBe(true);
});

test('strain matches the mockup on random positions', async () => {
  // The mockup has no sea.
  const w = landOnly((await realWorlds())[SU_CHEP]!);
  const mock = mockup('o2');
  const dice = { random: 5 };
  let strained = 0;
  for (let round = 0; round < 40; round++) {
    const s = startGame(w, { player: 'dinh-bo-linh', difficulty: 'normal', seed: round });
    s.corps = s.corps.filter((c) => c.faction < LORDS.length);
    const war = (enemy: number) => ({ sides: [0, enemy] as [number, number], since: 1, stakes: [{ land: {}, capital: 0, landPoints: 0, men: 0, killed: 0, killedBy: {} }, { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0, killedBy: {} }] as never, helpers: [enemy === 4 ? [{ faction: 2, men: 0, lost: 0, against: 0 }] : [], []] as War['helpers'], quiet: [0, 0] as [number, number] });
    s.wars = [war(4), war(5)];
    s.alliances = [{ sides: [0, 2], until: 999, since: 1 }];
    s.owner = s.owner.map((owner) => (owner > LORDS.length ? 0 : random(dice) < 0.2 ? [1, 3, 5, 6][randomIndex(dice, 4)]! : owner));
    for (const c of s.corps) if ([0, 2, 4, 5].includes(c.faction)) { c.at = randomIndex(dice, 52); c.cutOffTurns = randomIndex(dice, 6); }
    // The mockup supplies a lost capital from the largest area as well, but only knows the original seats.
    const game = toMockup(mock, s);
    for (const c of s.corps) {
      const theirs = mock.strain(game.corps.find((twin) => twin.id === c.id)!);
      const ours = w.rules.supply.strain(w, s, c);
      expect(ours?.cutOff ?? false).toBe(theirs?.iso ?? false);
      // The mockup also surrounds corps that have land of their own side next door.
      if (!ours || !theirs || ours.surrounded !== theirs.sg) continue;
      expect(ours.loss).toBeCloseTo(theirs.p, 9);
      strained++;
    }
  }
  expect(strained).toBeGreaterThan(50);
});

describe('supplies over the sea', () => {
  /** The capital at one coast, a corps on land it has just taken at the other; a second way leads round the outer zone. */
  const overseas = (more: Partial<Setup> = {}) => {
    const game = testGame({
      links: 'port-inland beach-hill', factions: { me: 'port inland', enemy: 'beach hill' }, wars: ['me-enemy'],
      seas: 'bay gulf outer', seaLinks: 'port-bay bay-gulf gulf-beach bay-outer', buildings: { port: ['port'] }, ...more,
    });
    game.s.occupier[game.p('beach')] = 1;
    return game;
  };
  const strainAt = ({ w, s, corps }: TestGame, at = 'beach') => w.rules.supply.strain(w, s, corps('me', at, 1000));

  test('come from a port of our own', () => {
    expect(strainAt(overseas())).toBeNull();
    expect(strainAt(overseas({ buildings: {} }))).toMatchObject({ cutOff: true });
  });

  test('come from the port of an ally whose land leads home', () => {
    const factions = { me: 'inland', friend: 'port', enemy: 'beach hill' };
    expect(strainAt(overseas({ factions, alliances: ['me-friend'], wars: ['me-enemy'] }))).toBeNull();
    expect(strainAt(overseas({ factions }))).toMatchObject({ cutOff: true });
  });

  test('stop at a zone with an enemy corps, unless there is a way round it', () => {
    const blocked = overseas();
    blocked.corps('enemy', 'gulf', 500);
    expect(strainAt(blocked)).toMatchObject({ cutOff: true });
    const round = overseas({ seaLinks: 'port-bay bay-gulf gulf-beach bay-outer outer-beach' });
    round.corps('enemy', 'gulf', 500);
    expect(strainAt(round)).toBeNull();
  });

  test('without the capital, come from the largest area by land', () => {
    const game = overseas({ links: 'cap port-inland beach-hill', factions: { me: 'cap port inland', enemy: 'beach hill' } });
    game.s.occupier[game.p('cap')] = game.f('enemy') + 1;
    expect(strainAt(game)).toBeNull();
    game.s.buildings[game.p('port')] = [];
    expect(strainAt(game)).toMatchObject({ cutOff: true });
  });
});
