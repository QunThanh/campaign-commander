import { describe, expect, test } from 'vitest';
import { fleetRoom, landingFor, seaOrder } from '../../packs/rules/co-ban/lib/fleet.ts';
import type { Corps } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

/** A country of the computer with a port at one coast, and the player at the other, three zones away. */
const board = (more: Partial<Setup> = {}): TestGame => testGame({
  links: 'cap-port port-inland beach-back', factions: { me: 'beach back', foe: 'cap port inland' }, wars: ['me-foe'],
  seas: 'bay gulf deep', seaLinks: 'port-bay bay-gulf gulf-deep deep-beach', buildings: { port: ['port'] }, thinking: true, ...more,
});
/** Men of a corps that is `odds` times stronger than the 2,000 or so who hold the beach. */
const menFor = ({ w, s, p }: TestGame, odds: number): number => Math.round(w.rules.combat.defencePower(w, s, p('beach')) * odds);
const orders = ({ w, s }: TestGame) => { w.rules.ai.orders(w, s); return s.corps.map(({ order }) => order); };

describe('how many corps may be at sea', () => {
  test('a third of them, without those that are there', () => {
    const room = (land: number, sea: number) => {
      const game = board();
      for (let i = 0; i < land; i++) game.corps('foe', 'cap', 1000);
      for (let i = 0; i < sea; i++) game.corps('foe', 'bay', 1000);
      return fleetRoom(game.w, game.s)[game.f('foe')];
    };
    expect([room(2, 0), room(3, 0), room(7, 0), room(2, 1), room(1, 2)]).toEqual([0, 1, 2, 0, 0]);
  });

  test('orders that lead over the sea wait when there is no room', () => {
    // The guard of the capital is on the other side of the water.
    const away = (others: number) => {
      const game = board({ links: 'cap-port isle beach-back', factions: { me: 'beach back', foe: 'cap port isle' }, buildings: { port: ['port'], isle: ['port'] }, wars: [], seaLinks: 'port-bay bay-isle bay-gulf gulf-deep deep-beach' });
      game.corps('foe', 'isle', 1000);
      for (let i = 0; i < others; i++) game.corps('foe', 'port', 1000);
      return { first: orders(game)[0], cap: game.p('cap') };
    };
    expect(away(1).first).toEqual({ type: 'defend' });
    const { first, cap } = away(2);
    expect(first).toEqual({ type: 'move', to: cap });
  });

  test('a corps that is told to go to another coast gets there', () => {
    const game = board({ links: 'cap isle beach-back', factions: { me: 'beach back', foe: 'cap isle' }, buildings: { cap: ['port'], isle: ['port'] }, wars: [], seas: 'bay mid gulf deep', seaLinks: 'cap-bay bay-mid mid-isle bay-gulf gulf-deep deep-beach' });
    game.corps('foe', 'isle', 1000);
    for (let i = 0; i < 2; i++) game.corps('foe', 'cap', 1000);
    let { s } = game;
    game.w.rules.ai.orders(game.w, s);
    const places = [1, 2, 3].map(() => { s = runTurn(game.w, s).state; return s.corps.find(({ number }) => number === 1)?.at; });
    expect(places).toEqual([game.p('mid'), game.p('bay'), game.p('cap')]);
  });

  test('two corps do not take the same place in one turn', () => {
    const game = board();
    game.corps('foe', 'cap', 1000);
    const strong = menFor(game, 2);
    game.corps('foe', 'port', strong);
    game.corps('foe', 'port', strong);
    game.corps('foe', 'port', strong);
    expect(orders(game).filter((order) => order?.type === 'attack')).toEqual([{ type: 'attack', to: game.p('beach') }]);
  });
});

test('those for whom there is no room at sea do something else', () => {
  const game = board({ links: 'cap-port port-inland port-wild beach-back' });
  const strong = menFor(game, 2);
  for (const at of ['cap', 'port', 'port']) game.corps('foe', at, strong);
  expect(orders(game).slice(1)).toEqual([{ type: 'attack', to: game.p('beach') }, { type: 'attack', to: game.p('wild') }]);
});

describe('a landing', () => {
  const landing = (odds: number, more: Partial<Setup> = {}, at = 'port', about: Partial<Corps> = {}) => {
    const game = board(more);
    const { w, s } = game;
    const found = landingFor(w, s, game.corps('foe', at, menFor(game, odds), about));
    return found && w.bundle.map.provinces[found.province]?.id;
  };

  test('is worth it from 1.3 times the strength of the coast', () => {
    expect([landing(1.31), landing(1.29)]).toEqual(['beach', null]);
  });

  test('begins at a port of the own side, also one a short march away', () => {
    expect(landing(2, {}, 'cap')).toBe('beach');
    expect(landing(2, { buildings: {} })).toBeNull();
    expect(landing(2, { buildings: { beach: ['port'] } })).toBeNull();
  });

  test('needs a war, and no more than three zones to cross', () => {
    expect(landing(2, { wars: [] })).toBeNull();
    expect(landing(2, { seas: 'bay gulf deep far', seaLinks: 'port-bay bay-gulf gulf-deep deep-far far-beach' })).toBeNull();
  });

  test('is no use where the way on foot is as short', () => {
    // Three provinces away on foot, or one zone: two turns either way for horses, three against two for the others.
    const near = { links: 'cap-port port-m1 m1-m2 m2-beach beach-back', factions: { me: 'beach back', foe: 'cap port m1 m2' }, seas: 'bay', seaLinks: 'port-bay bay-beach' };
    expect(landing(2, near)).toBe('beach');
    expect(landing(2, near, 'port', { units: [{ class: 'horse', lag: 0, men: 9000 }] })).toBeNull();
  });

  test('is looked for without a search over the whole map', () => {
    const game = board();
    const corps = game.corps('foe', 'port', menFor(game, 2));
    let steps = 0;
    const { stepCost } = game.w.rules.movement;
    game.w.rules.movement = { ...game.w.rules.movement, stepCost: (...about) => { steps++; return stepCost(...about); } };
    expect([landingFor(game.w, game.s, corps)?.province, steps]).toEqual([game.p('beach'), 0]);
  });

  test('is not for engines', () => {
    expect(landing(3, {}, 'port', { engines: 2 })).toBeNull();
  });

  test('is ordered by lords who have nothing better to do, never to the guard of the capital', () => {
    const game = board();
    const strong = menFor(game, 2);
    game.corps('foe', 'cap', strong);
    game.corps('foe', 'port', strong);
    game.corps('foe', 'inland', 1000);
    expect(orders(game)).toEqual([{ type: 'defend' }, { type: 'attack', to: game.p('beach') }, { type: 'defend' }]);
  });

  test('is ordered by allies of the player too, without any chance in it', () => {
    const game = board({ links: 'home cap-port port-inland beach-back', factions: { me: 'home', foe: 'cap port inland', prey: 'beach back' }, wars: ['foe-prey', 'me-prey'], alliances: ['me-foe'] });
    const strong = menFor(game, 2);
    game.corps('foe', 'cap', 1000);
    game.corps('foe', 'port', strong);
    game.corps('foe', 'inland', 1000);
    const before = game.s.random;
    game.w.rules.ai.joinPlayer(game.w, game.s);
    const first = structuredClone(game.s.corps);
    expect(first[1]!.order).toEqual({ type: 'attack', to: game.p('beach') });
    game.w.rules.ai.joinPlayer(game.w, game.s);
    expect(game.s.corps).toEqual(first);
    expect(game.s.random).toBe(before);
  });
});

describe('at sea', () => {
  /** A corps in the last zone before the beach that is to attack it. */
  const underWay = (odds: number, about: Partial<Corps> = {}, more: Partial<Setup> = {}) => {
    const game = board(more);
    const corps = game.corps('foe', 'deep', menFor(game, odds), { order: { type: 'attack', to: game.p('beach') }, ...about });
    return { game, corps, next: () => seaOrder(game.w, game.s, corps) };
  };

  test('a corps keeps its target while the odds hold, though another one would be easier', () => {
    const { game, corps, next } = underWay(1.2, {}, { links: 'cap-port port-inland beach-back cove', factions: { me: 'beach back cove', foe: 'cap port inland' }, seaLinks: 'port-bay bay-gulf gulf-deep deep-beach deep-cove' });
    game.corps('me', 'beach', 100);
    expect(next()).toEqual({ type: 'attack', to: game.p('beach') });
    corps.order = next();
    expect(next()).toEqual({ type: 'attack', to: game.p('beach') });
  });

  test('it goes to the closest coast of its side when the landing no longer pays', () => {
    const { game, next } = underWay(1.4);
    game.corps('me', 'beach', 9000);
    expect(next()).toEqual({ type: 'move', to: game.p('port') });
  });

  test('worn out corps, those too small to take anything and engines go ashore', () => {
    for (const about of [{ full: 90_000 }, { units: [{ class: 'foot', lag: 0, men: 15 }] }, { engines: 1 }]) {
      const { game, next } = underWay(5, about);
      expect(next()).toEqual({ type: 'move', to: game.p('port') });
    }
  });

  test('without a coast to go to it lands where the least resistance is', () => {
    const { game, next } = underWay(0.5, { order: null });
    game.s.owner = game.s.owner.map(() => 1);
    game.corps('me', 'port', 5000);
    expect(next()).toEqual({ type: 'attack', to: game.p('beach') });
  });

  test('land without a lord will do when there is nothing else', () => {
    const { game, next } = underWay(2, { order: null }, { wars: [], factions: { me: 'back port', foe: 'cap inland' } });
    expect(next()).toEqual({ type: 'attack', to: game.p('beach') });
  });

  test('however far away that is', () => {
    const { game, next } = underWay(2, { order: null }, { wars: [], factions: { me: 'back port', foe: 'cap inland' }, seas: 'bay gulf deep far more last', seaLinks: 'port-bay bay-gulf gulf-deep deep-far far-more more-last last-beach' });
    expect(next()).toEqual({ type: 'attack', to: game.p('beach') });
  });

  test('its orders come from here, also for the corps with the lowest number', () => {
    const { game, corps } = underWay(2);
    expect([orders(game)[0], corps.order]).toEqual([{ type: 'attack', to: game.p('beach') }, { type: 'attack', to: game.p('beach') }]);
  });
});
