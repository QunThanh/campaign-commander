import { beforeAll, describe, expect, test } from 'vitest';
import { applyCommand, orderProblem } from '../../src/core/commands.ts';
import { allied, isFighting, warBetween } from '../../src/core/diplomacy.ts';
import { booksOf } from '../../src/core/economy.ts';
import { declareWar, demandProblem } from '../../src/core/peace.ts';
import { borderingFactions } from '../../src/core/relations.ts';
import type { World } from '../../src/core/rules.ts';
import { startGame } from '../../src/core/setup.ts';
import { termsProblem } from '../../src/core/settlement.ts';
import { menOf, type Corps, type GameState, type TurnEvent } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { bestDemand, bestTerms, taxFor } from '../../packs/rules/co-ban/ai.ts';
import { realWorlds, SU_CHEP } from '../helpers/realWorld.ts';
import { shippedRules, testGame, type Setup } from '../helpers/world.ts';

const play = (setup: Setup) => testGame({ ...setup, thinking: true });
/** Orders over several seeds, for choices the computer leaves to chance. */
const overSeeds = (s: GameState, run: (copy: GameState) => unknown, seeds = 30): Set<string> =>
  new Set(Array.from({ length: seeds }, (_, seed) => { const copy = { ...structuredClone(s), random: seed * 7919 }; return JSON.stringify(run(copy)); }));

describe('lords at war', () => {
  const board = () => play({ links: 'cap-edge edge-me cap-me', factions: { me: 'me', enemy: 'cap edge' }, wars: ['me-enemy'] });

  test('corps 1 stays in the capital, others attack what they can take', () => {
    const { w, s, p, corps } = board();
    corps('enemy', 'cap', 20_000);
    corps('enemy', 'edge', 5000);
    const orders = overSeeds(s, (copy) => { w.rules.ai.orders(w, copy); return copy.corps.map((c) => c.order); });
    expect([...orders]).toEqual([JSON.stringify([{ type: 'defend' }, { type: 'attack', to: p('me') }])]);
  });

  test('nobody attacks what is too strong', () => {
    const { w, s, corps } = board();
    corps('me', 'me', 5000);
    corps('enemy', 'cap', 3000);
    corps('enemy', 'edge', 5000);
    expect(overSeeds(s, (copy) => { w.rules.ai.orders(w, copy); return copy.corps.slice(1).map((c) => c.order?.type); })).toEqual(new Set(['["defend","defend"]']));
  });

  test('corps 1 goes back to its capital', () => {
    const { w, s, p, corps } = board();
    const first = corps('enemy', 'edge', 3000);
    w.rules.ai.orders(w, s);
    expect(first.order).toEqual({ type: 'move', to: p('cap') });
  });

  test('a corps in a siege keeps its order', () => {
    const { w, s, p, corps } = board();
    corps('enemy', 'cap', 3000);
    const busy = corps('enemy', 'edge', 500, { engaged: true, order: { type: 'attack', to: p('me') } });
    w.rules.ai.orders(w, s);
    expect(busy.order).toEqual({ type: 'attack', to: p('me') });
  });

  test('weaker intruders are met on the way', () => {
    const { w, s, p, corps } = play({ links: 'cap-a a-b b-me', factions: { me: 'me', enemy: 'cap a b' }, wars: ['me-enemy'] });
    corps('enemy', 'cap', 3000);
    const guard = corps('enemy', 'a', 3000);
    corps('me', 'b', 1000);
    w.rules.ai.orders(w, s);
    expect(guard.order).toEqual({ type: 'move', to: p('b') });
  });
});

describe('lords at war that gather', () => {
  test('a weaker intruder comes before a province they could take', () => {
    const { w, s, p, corps } = play({ links: 'cap-a a-b a-me', factions: { me: 'me', enemy: 'cap a b' }, wars: ['me-enemy'] });
    corps('enemy', 'cap', 3000);
    const near = corps('enemy', 'a', 9000);
    const thief = corps('me', 'b', 1000);
    w.rules.ai.orders(w, s);
    expect(near.order).toEqual({ type: 'move', to: p('b') });
    thief.at = p('me');
    w.rules.ai.orders(w, s);
    expect(near.order).toEqual({ type: 'attack', to: p('me') });
  });

  test('nobody counts on corps that are being joined to make room for a new one', () => {
    const after = (money: number) => {
      const { w, s, corps } = play({ links: 'cap-a cap-b back-a back-cap a-me b-me', factions: { me: 'me', enemy: 'cap a b back' }, wars: ['me-enemy'], people: { cap: 100_000, a: 100_000, b: 100_000, back: 100_000 }, money: { enemy: money } });
      corps('me', 'me', 2000, { order: { type: 'defend' } });
      corps('enemy', 'cap', 1500);
      for (const [at, men] of [['back', 1200], ['back', 2800], ['cap', 4000]] as const) corps('enemy', at, men);
      w.rules.ai.orders(w, s);
      return s.corps.slice(2).map(({ order }) => order?.type);
    };
    expect([after(0), after(20_000)]).toEqual([['move', 'move', 'move'], ['merge', 'defend', 'defend']]);
  });
});

describe('weak corps of the computer', () => {
  const board = () => play({ links: 'cap-edge edge-me me-far', factions: { me: 'me far', enemy: 'cap edge' }, wars: ['me-enemy'] });

  test('merge when they stand together, but engines keep to themselves', () => {
    const { w, s, corps } = board();
    const [one, two, three, large, guns] = [corps('enemy', 'edge', 900), corps('enemy', 'edge', 900), corps('enemy', 'edge', 900), corps('enemy', 'edge', 5000), corps('enemy', 'edge', 900, { engines: 1 })];
    w.rules.ai.orders(w, s);
    expect([one, two, three].map(({ order }) => order)).toEqual([{ type: 'defend' }, { type: 'merge', into: one!.id }, { type: 'merge', into: one!.id }]);
    for (const other of [large, guns]) expect(other!.order?.type).not.toBe('merge');
  });

  test('go home when more than half of the men are gone, and wait there', () => {
    const { w, s, p, corps } = board();
    corps('enemy', 'cap', 5000);
    s.occupier[p('me')] = 2;
    const tired = corps('enemy', 'me', 2000, { full: 5000, lost: 3000 });
    const fresh = corps('enemy', 'me', 9000);
    expect(overSeeds(s, (copy) => { w.rules.ai.orders(w, copy); return copy.corps[1]?.order; })).toEqual(new Set([JSON.stringify({ type: 'move', to: p('edge') })]));
    expect(overSeeds(s, (copy) => { w.rules.ai.orders(w, copy); return copy.corps[2]?.order?.type; }).has('"attack"')).toBe(true);
    expect(fresh.order).toBeNull();
    tired.at = p('edge');
    expect(overSeeds(s, (copy) => { w.rules.ai.orders(w, copy); return copy.corps[1]?.order?.type; })).toEqual(new Set(['"defend"']));
  });

  test('are filled up at home before a new one is raised', () => {
    const after = (id: string, more: Partial<Corps> = {}, setup: Partial<Setup> = {}) => {
      const game = play({ links: 'cap-edge edge-me me-far', factions: { me: 'me far', enemy: 'cap edge' }, wars: ['me-enemy'], people: { cap: 100_000, edge: 100_000 }, ...setup });
      const thin = game.corps('enemy', id, 1500, { full: 1500, raised: 5000, ...more });
      const before = menOf(thin);
      game.w.rules.ai.recruit(game.w, game.s);
      return [menOf(thin) - before, game.s.corps.length - 1];
    };
    expect(after('edge')[0]).toBe(3500);
    // Money for 3,500 men and their wages, but not for another corps after them.
    expect(after('edge', {}, { money: { enemy: 900 } })).toEqual([3500, 0]);
    expect(after('edge', { engaged: true, order: { type: 'attack', to: 2 } })[0]).toBe(0);
    expect(after('me')[0]).toBe(0);
    expect([after('edge', { raised: 1799 })[0], after('edge', { raised: 1800 })[0]]).toEqual([0, 300]);
  });

  test('of the player are left to the player', () => {
    const { w, s, corps } = board();
    const mine = corps('me', 'far', 1500, { raised: 5000 });
    w.rules.ai.recruit(w, s);
    expect(menOf(mine)).toBe(1500);
  });

  test('engines come up to the walls of an enemy, and never guard the capital', () => {
    const { w, s, p, corps } = play({ links: 'cap-a a-b b-c c-me', factions: { me: 'me', enemy: 'cap a b c' }, wars: ['me-enemy'], buildings: { me: ['wall'] } });
    const guns = corps('enemy', 'cap', 1000, { engines: 2 });
    const guard = corps('enemy', 'a', 3000);
    w.rules.ai.orders(w, s);
    expect(guns.order).toEqual({ type: 'move', to: p('b') });
    expect(guard.order).toEqual({ type: 'move', to: p('cap') });
  });
});

describe('unowned land and neighbours', () => {
  const board = (men: number, garrison = 600) => {
    const game = play({ links: 'cap-edge edge-wild edge-lord edge-chief x', factions: { me: 'x', other: 'cap edge', lord: 'lord', chief: 'chief' }, chieftains: ['chief'] });
    game.s.garrison[game.p('wild')] = garrison;
    game.corps('other', 'cap', 9000);
    return { ...game, scout: game.corps('other', 'edge', men) };
  };

  test('a lord takes unowned land next to it when 1.3 times stronger, and leaves everybody else alone', () => {
    for (const [men, type] of [[800, 'attack'], [770, 'defend']] as const) {
      const { w, s, p, scout } = board(men);
      w.rules.ai.orders(w, s);
      expect(scout.order).toEqual(type === 'attack' ? { type, to: p('wild') } : { type });
    }
    const { w, s, scout } = board(9000, 50_000);
    w.rules.ai.orders(w, s);
    expect(scout.order).toEqual({ type: 'defend' });
  });

  test('a chieftain never leaves its seat, not even at war', () => {
    const { w, s, corps } = play({ links: 'seat-me seat-wild', factions: { me: 'me', chief: 'seat' }, chieftains: ['chief'], wars: ['me-chief'] });
    const [one, two] = [corps('chief', 'seat', 9000), corps('chief', 'seat', 9000)];
    expect(overSeeds(s, (copy) => { w.rules.ai.orders(w, copy); return copy.corps.map((c) => c.order?.type); })).toEqual(new Set(['["defend","defend"]']));
    w.rules.ai.orders(w, s);
    expect([one.order, two.order]).toEqual([{ type: 'defend' }, { type: 'defend' }]);
  });
});

describe('allies', () => {
  const board = () => play({ links: 'me-target friend-target', factions: { me: 'me', ally: 'friend', enemy: 'target' }, wars: ['me-enemy'], alliances: ['me-ally'], helpers: ['me-enemy:ally'] });

  test('join an attack of the player next to them, in the same turn, and stop when it is called off', () => {
    const { w, s, p, corps } = board();
    const mine = corps('me', 'me', 2000);
    const friend = corps('ally', 'friend', 2000);
    corps('enemy', 'target', 1000);
    w.rules.ai.orders(w, s);
    expect(friend.order).toEqual({ type: 'defend' });
    const given = applyCommand(w, s, { type: 'order', corps: mine.id, order: { type: 'attack', to: p('target') } }).state;
    expect(given.corps[1]?.order).toEqual({ type: 'attack', to: p('target') });
    expect(given.random).toBe(s.random);
    expect(applyCommand(w, given, { type: 'clearOrder', corps: mine.id }).state.corps[1]?.order).toEqual({ type: 'defend' });
    const { events } = runTurn(w, given);
    expect(events.find((e) => e.type === 'assault')).toMatchObject({ province: p('target'), attacker: 0, joint: 0.05 });
  });

  test('do not join with too few men to take land', () => {
    for (const [men, least, type] of [[20, 21, 'defend'], [21, 21, 'attack'], [20, 0, 'attack']] as const) {
      const { w, s, p, corps } = board();
      w.bundle.balance.combat.captureMen = least;
      const mine = corps('me', 'me', 5000);
      corps('ally', 'friend', men);
      const { state } = applyCommand(w, s, { type: 'order', corps: mine.id, order: { type: 'attack', to: p('target') } });
      expect(state.corps[1]?.order?.type).toBe(type);
    }
  });

  test('do nothing against the enemy while they have not been called', () => {
    const { w, s, p, corps } = board();
    s.wars[0]!.helpers = [[], []];
    const mine = corps('me', 'me', 5000);
    const friend = corps('ally', 'friend', 9000);
    const { state } = applyCommand(w, s, { type: 'order', corps: mine.id, order: { type: 'attack', to: p('target') } });
    expect(state.corps.find(({ id }) => id === friend.id)?.order).toEqual({ type: 'defend' });
  });

  test('stay out of a hopeless attack, and of one that is still on its way', () => {
    const { w, s, p, corps } = play({ links: 'far-me me-target friend-target', factions: { me: 'me far', ally: 'friend', enemy: 'target' }, wars: ['me-enemy'], alliances: ['me-ally'], helpers: ['me-enemy:ally'] });
    const mine = corps('me', 'far', 9000);
    corps('ally', 'friend', 500);
    const { state } = applyCommand(w, s, { type: 'order', corps: mine.id, order: { type: 'attack', to: p('target') } });
    expect(state.corps[1]?.order).toEqual({ type: 'defend' });
    mine.at = p('me');
    mine.units[0]!.men = 1000;
    expect(applyCommand(w, s, { type: 'order', corps: mine.id, order: { type: 'attack', to: p('target') } }).state.corps[1]?.order).toEqual({ type: 'defend' });
  });
});

describe('diplomacy of the computer', () => {
  test('from 80% it demands the capital first, then the best provinces, until its points run out', () => {
    const { w, s, p, f } = play({
      links: 'x-cap cap-good cap-poor good-deep x-poor y', factions: { me: 'cap good poor deep', enemy: 'x', other: 'y' },
      buildings: { good: ['farm', 'moat', 'stable', 'medic'], deep: ['farm'], cap: ['wall'] },
    });
    declareWar(w, s, 0, 1);
    for (const id of ['cap', 'good', 'deep']) s.occupier[p(id)] = f('enemy') + 1;
    // 20 points: 11 for the capital, 6 for the good province, 3 for the one behind it. Nothing is left for the poor one.
    const events = w.rules.ai.diplomacy(w, s);
    expect(events).toEqual([{ type: 'peace', winner: 1, loser: 0, provinces: [p('cap'), p('good'), p('deep')], men: 0, money: 0 }]);
    expect(s.factions[0]).toMatchObject({ alive: true, capital: p('poor') });
  });

  test('what is left of its points becomes money, as far as the loser has any', () => {
    const demand = (money: number) => {
      const { w, s, p, f, corps } = play({ links: 'x-cap cap-far', factions: { me: 'cap far', enemy: 'x' }, money: { me: money } });
      corps('me', 'far', 6000);
      declareWar(w, s, 0, 1);
      s.occupier[p('cap')] = f('enemy') + 1;
      s.wars[0]!.stakes[0].killed = 6000;
      const made = bestDemand(w, s, s.wars[0]!, f('enemy'));
      expect(demandProblem(w, s, s.wars[0]!, f('enemy'), made)).toBeNull();
      expect(made.provinces).toEqual([p('cap'), p('far')]);
      return made.money;
    };
    // 16 points, 12 of them for the land.
    expect([demand(10_000), demand(500), demand(0), demand(-500)]).toEqual([1200, 500, 0, 0]);
  });

  test('small lords look for a protector before anything else is paid for', () => {
    const { w, s, corps } = play({ links: 'me-a a-b', factions: { me: 'me', small: 'a', large: 'b' }, tickets: { small: 2 } });
    corps('large', 'b', 30_000);
    const begun = overSeeds(s, (copy) => { w.rules.ai.diplomacy(w, copy); return copy.efforts.filter(({ from }) => from === 1).map(({ to, kind }) => [to, kind]); }, 200);
    expect(begun).toContain(JSON.stringify([[2, 'improve']]));
  });

  test('below 80% the war goes on', () => {
    const { w, s, p } = play({ links: 'x-a a-cap', factions: { me: 'cap a', enemy: 'x' } });
    declareWar(w, s, 0, 1);
    s.occupier[p('a')] = 2;
    expect(w.rules.ai.diplomacy(w, s).filter((e) => e.type === 'peace')).toEqual([]);
    expect(warBetween(s, 0, 1)).toBeDefined();
  });

  test('half as strong as the player, it may ask for a ceasefire after ten turns', () => {
    const asks = (men: number, turns = 10) => {
      const { w, s, corps } = play({ links: 'a-b', factions: { me: 'a', enemy: 'b' }, money: { me: 0, enemy: 0 } });
      corps('me', 'a', men);
      declareWar(w, s, 0, 1);
      s.turn += turns;
      return overSeeds(s, (copy) => w.rules.ai.diplomacy(w, copy).map((e) => e.type), 100);
    };
    expect(asks(10_000, 9)).toEqual(new Set(['[]']));
    expect(asks(10_000)).toEqual(new Set(['[]', '["ceasefireOffered"]']));
    expect(asks(9000)).toEqual(new Set(['[]']));
  });

  /** One and two are lords; `one` holds land of two worth 4, 3 and 3 points when it is asked for. */
  const front = (names: [string, string], taken: string) => {
    const [one, two] = names;
    const made = play({
      links: 'one-a a-b b-c c-two two-far far-me', factions: names.includes('me') ? { me: one === 'me' ? 'one' : 'two a b c far', foe: one === 'me' ? 'two a b c far' : 'one' } : { me: 'me', [one]: 'one', [two]: 'two a b c far' },
      buildings: { a: ['farm', 'tower'], b: ['farm'], c: ['farm'] }, money: { me: 0, foe: 0 }, tickets: { me: 2, [one]: 2, [two]: 2 },
    });
    declareWar(made.w, made.s, made.f(one), made.f(two));
    for (const id of taken.split(' ').filter(Boolean)) made.s.occupier[made.p(id)] = made.f(one) + 1;
    made.s.turn += 10;
    return made;
  };
  /** Points come from land and from men killed; the loser of the board has lost none. */
  const setLead = ({ w, s }: ReturnType<typeof front>, by: number, lead: number) => {
    w.rules = { ...w.rules, peace: { ...w.rules.peace, score: (_w, _s, _war, side) => ({ progress: 0.3, points: side === by ? lead + 2 : 2 }) } };
    return s.wars[0]!;
  };

  test('ahead by three points it asks for land it holds, as much as it is ahead, and never for more', () => {
    const game = front(['foe', 'me'], 'a b c');
    const { w, s, p, f } = game;
    const wish = (lead: number) => bestTerms(w, s, setLead(game, f('foe'), lead), f('foe'), false);
    expect([wish(2), wish(3), wish(7), wish(10), wish(99)]).toEqual([null, [p('b')], [p('a'), p('b')], [p('a'), p('b'), p('c')], [p('a'), p('b'), p('c')]].map((take) => take && { take, give: [], money: 0 }));
    const offered = (change: () => void) => { setLead(game, f('foe'), 7); change(); return overSeeds(s, (copy) => w.rules.ai.diplomacy(w, copy), 100); };
    const offer = JSON.stringify([{ type: 'ceasefireOffered', by: f('foe'), to: f('me'), refused: false, terms: { take: [p('a'), p('b')], give: [], money: 0 } }]);
    expect(offered(() => {})).toEqual(new Set(['[]', offer]));
    expect(offered(() => { s.factions[f('foe')]!.tickets = 0; })).toEqual(new Set(['[]']));
    s.factions[f('foe')]!.tickets = 2;
    expect(offered(() => { s.turn -= 1; })).toEqual(new Set(['[]']));
  });

  test('hopeless, it offers land the player holds, as much as the player is ahead; without any a white peace', () => {
    const offers = (taken: string, lead: number) => {
      const game = front(['me', 'foe'], taken);
      const { w, s, f, corps } = game;
      corps('me', 'one', 90_000);
      setLead(game, f('me'), lead);
      return [game, overSeeds(s, (copy) => { w.rules.ai.diplomacy(w, copy); return copy.peaceOffers.map(({ terms }) => terms); }, 100)] as const;
    };
    const [{ p }, some] = offers('a b c', 7);
    expect(some).toEqual(new Set(['[]', JSON.stringify([{ take: [], give: [p('a'), p('b')], money: 0 }])]));
    expect(offers('', 7)[1]).toEqual(new Set(['[]', '[null]']));
    expect(offers('a b c', 0)[1]).toEqual(new Set(['[]', '[null]']));
  });

  test('it never asks for the last province of a country', () => {
    const game = play({ links: 'one-a', factions: { me: 'one', foe: 'a' } });
    declareWar(game.w, game.s, 0, 1);
    game.s.occupier[game.p('a')] = 1;
    game.w.rules = { ...game.w.rules, peace: { ...game.w.rules.peace, score: () => ({ progress: 0.3, points: 50 }), landPrice: () => 1 } };
    game.w.rules.peace.score = (_w, _s, _war, side) => ({ progress: 0.3, points: side === 0 ? 50 : 0 });
    expect([bestTerms(game.w, game.s, game.s.wars[0]!, 0, false), bestTerms(game.w, game.s, game.s.wars[0]!, 1, true)]).toEqual([null, null]);
  });

  test('two countries of the computer negotiate by the same rules', () => {
    const game = front(['foe', 'other'], 'a b c');
    const { w, s, p, f } = game;
    const war = setLead(game, f('foe'), 7);
    expect(termsProblem(w, s, f('foe'), f('other'), bestTerms(w, s, war, f('foe'), false)!)).toBeNull();
    const heard = [...overSeeds(s, (copy) => w.rules.ai.diplomacy(w, copy).map((event) => ('take' in event ? [event.type, event.by, event.take, event.give] : [event.type])), 200)];
    // Whoever is ahead asks for it, and whoever is weaker offers it.
    expect(heard).toContain(JSON.stringify([['settled', f('foe'), [p('a'), p('b')], []]]));
    expect(heard.some((one) => one.includes('ceasefireOffered'))).toBe(true);
  });

  test('two countries of the computer may end their war as well, and only the weaker one asks', () => {
    const talks = (own: number, foreign: number) => {
      const { w, s, corps } = play({ links: 'me-a a-b', factions: { me: 'me', a: 'a', b: 'b' }, money: { me: 0, a: 0, b: 0 } });
      if (own > 0) corps('a', 'a', own);
      if (foreign > 0) corps('b', 'b', foreign);
      declareWar(w, s, 1, 2);
      // Not before it has been fought for ten turns.
      s.turn += 9;
      expect(overSeeds(s, (copy) => w.rules.ai.diplomacy(w, copy), 100)).toEqual(new Set(['[]']));
      s.turn += 1;
      return overSeeds(s, (copy) => {
        const events = w.rules.ai.diplomacy(w, copy);
        expect(events.some(({ type }) => type === 'ceasefire')).toBe(!warBetween(copy, 1, 2));
        return events;
      }, 100);
    };
    const [made, refused] = [{ type: 'ceasefire', sides: [1, 2], payer: null, money: 0 }, { type: 'ceasefireOffered', by: 1, to: 2, refused: true, terms: null }];
    expect(talks(1000, 5000)).toEqual(new Set(['[]', JSON.stringify([made]), JSON.stringify([refused])]));
    expect(talks(5000, 1000)).toEqual(new Set(['[]', JSON.stringify([{ type: 'ceasefire', sides: [2, 1], payer: null, money: 0 }]), JSON.stringify([{ type: 'ceasefireOffered', by: 2, to: 1, refused: true, terms: null }])]));
    // Two that are equal do not fight for ever either.
    expect(talks(5000, 5000).size).toBe(3);
  });

  test('a lord next to the player may declare war, but not early, not on two fronts, not in a truce, and never a chieftain', () => {
    const declared = (change: (s: GameState) => void) => {
      const { w, s, corps } = play({ links: 'me-near me-chief near-far', factions: { me: 'me', near: 'near', chief: 'chief', far: 'far' }, chieftains: ['chief'] });
      for (const men of [1000, 10_000]) corps('near', 'near', men);
      s.turn = 9;
      s.opinions['0-1'] = -60;
      change(s);
      return overSeeds(s, (copy) => w.rules.ai.diplomacy(w, copy));
    };
    expect(declared(() => {})).toEqual(new Set(['[]', JSON.stringify([{ type: 'warDeclared', by: 1, on: 0, just: true }])]));
    const none = new Set(['[]']);
    expect(declared((s) => (s.opinions['0-1'] = -59))).toEqual(none);
    expect(declared((s) => (s.turn = 3))).toEqual(none);
    expect(declared((s) => s.truces.push({ sides: [0, 1], until: 20 }))).toEqual(none);
    expect(declared((s) => s.alliances.push({ sides: [0, 1], until: 99, since: 1 }))).toEqual(none);
  });
});

describe('whole games', () => {
  let w: World;
  beforeAll(async () => { w = (await realWorlds())[SU_CHEP]!; });

  /** Two lords of the computer with a common border that nobody else fights yet. */
  const neighbours = (world: World, s: GameState): [number, number] => {
    const isFree = (faction: number) => faction !== s.player && s.factions[faction]?.kind === 'major' && !isFighting(s, faction) && !allied(s, faction, s.player);
    for (const [by] of s.factions.entries()) {
      const on = isFree(by) ? borderingFactions(world, s, by).find(isFree) : undefined;
      if (on !== undefined) return [by, on];
    }
    throw new Error('no two lords side by side');
  };

  test('every order of the computer is one the rules allow', () => {
    let checked = 0;
    for (let seed = 0; seed < 4; seed++) {
      let s = startGame(w, { player: 'dinh-bo-linh', difficulty: 'normal', seed });
      s.alliances.push({ sides: [0, 2], until: 99, since: 1 });
      for (const enemy of [4, 1]) declareWar(w, s, 0, enemy);
      const [by, on] = neighbours(w, s);
      declareWar(w, s, by, on);
      for (let turn = 0; turn < 40 && !s.outcome; turn++) {
        const mine = s.corps.find((c) => c.faction === 0 && !c.engaged);
        const target = mine && w.graph.neighbours[mine.at]?.find((next) => orderProblem(w, s, mine, { type: 'attack', to: next }) === null);
        if (mine && target !== undefined) s = applyCommand(w, s, { type: 'order', corps: mine.id, order: { type: 'attack', to: target } }).state;
        const problems = s.corps.flatMap((c) => {
          if (c.faction === 0 || c.engaged) return [];
          checked++;
          return c.order ? (orderProblem(w, s, c, c.order) ?? []) : ['no order'];
        });
        expect(problems).toEqual([]);
        s = runTurn(w, s).state;
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  test('the same game always goes the same way, with lords at war with each other', () => {
    const played = () => {
      let s = startGame(w, { player: 'dinh-bo-linh', difficulty: 'normal', seed: 5 });
      const [by, on] = neighbours(w, s);
      // Equals would only watch each other: it gets a second corps, three times as large.
      const [guard] = s.corps.filter(({ faction }) => faction === by);
      if (guard) s.corps.push({ ...structuredClone(guard), id: s.nextCorpsId++, number: 99, full: 15_000, raised: 15_000, units: guard.units.map((unit) => ({ ...unit, men: unit.men * 3 })) });
      declareWar(w, s, by, on);
      const events: TurnEvent[] = [];
      for (let turn = 0; turn < 40 && !s.outcome; turn++) { const result = runTurn(w, s); s = result.state; events.push(...result.events); }
      const attacked = events.some((event) => event.type === 'assault' && [by, on].includes(event.attacker));
      return [attacked, JSON.stringify(s)];
    };
    const first = played();
    expect(first[0]).toBe(true);
    expect(played()).toEqual(first);
  });

  test('without the player doing anything, lords spread over unowned land and nobody else loses any', () => {
    let s = startGame(w, { player: 'dinh-bo-linh', difficulty: 'easy', seed: 2 });
    const wild = s.owner.filter((owner) => owner === 0).length;
    const events: TurnEvent[] = [];
    for (let turn = 0; turn < 4; turn++) { const result = runTurn(w, s); s = result.state; events.push(...result.events); }
    expect(s.owner.filter((owner) => owner === 0).length).toBeLessThan(wild);
    expect(events.filter((e) => e.type === 'captured').every((e) => e.type === 'captured' && e.from === null)).toBe(true);
    expect(events.some((e) => e.type === 'occupied')).toBe(false);
  });
});

test('wars against chieftains, who never attack, do not keep the lords away', () => {
  const { w, s, corps } = play({ links: 'me-near me-one me-two', factions: { me: 'me', near: 'near', one: 'one', two: 'two' }, chieftains: ['one', 'two'] });
  for (const men of [1000, 10_000]) corps('near', 'near', men);
  s.turn = 9;
  s.opinions['0-1'] = -60;
  for (const chief of [2, 3]) declareWar(w, s, 0, chief);
  expect(overSeeds(s, (copy) => w.rules.ai.diplomacy(w, copy).filter((e) => e.type === 'warDeclared').length)).toEqual(new Set(['0', '1']));
});

describe('how the computer governs', () => {
  /** Only taxes and assimilation are decided; nobody fights, builds or raises corps. */
  const land = (setup: Partial<Setup> = {}) => {
    const game = testGame({ links: 'me-a a-b b-c c-other', factions: { me: 'me', lord: 'a b c', other: 'other' }, ...setup });
    game.w.rules = { ...game.w.rules, ai: { ...game.w.rules.ai, govern: shippedRules().ai.govern } };
    game.w.bundle.campaign.population = {};
    return game;
  };

  test.each([[true, 71, 'high'], [true, 70, 'normal'], [true, 55, 'low'], [true, 0, 'low'], [false, 100, 'normal'], [false, 56, 'normal'], [false, 55, 'low']] as const)(
    'at war: %s, worst province: %i, so taxes are %s', (isAtWar, lowest, level) => { expect(taxFor(isAtWar, lowest)).toBe(level); });

  test('the worst province decides, except occupied ones; the player is left alone', () => {
    const { w, s, p } = land({ wars: ['lord-other', 'me-other'] });
    const levels = () => { w.rules.ai.govern(w, s); return s.factions.map(({ taxLevel }) => taxLevel); };
    expect(levels()).toEqual(['normal', 'high', 'high']);
    s.stability[p('c')] = 60;
    expect(levels()).toEqual(['normal', 'normal', 'high']);
    s.occupier[p('c')] = 3;
    expect(levels()).toEqual(['normal', 'high', 'high']);
    s.stability[p('b')] = 20;
    expect(levels()).toEqual(['normal', 'low', 'high']);
  });

  test('what a turn takes in and what it does to the people follow the same level', () => {
    const { w, s, p } = land({ wars: ['lord-other'], money: { lord: 1000 } });
    s.stability = s.stability.map(() => 90);
    let state = s;
    const seen: string[] = [];
    for (let turn = 0; turn < 12; turn++) {
      const { taxLevel, money } = state.factions[1]!;
      seen.push(taxLevel);
      const [books, before] = [booksOf(w, state, 1), state.stability[p('b')]!];
      state = runTurn(w, state).state;
      expect(books.tax).toBeCloseTo(300 * w.bundle.balance.taxLevels[taxLevel].rate);
      expect(state.factions[1]!.money - money).toBe(books.change);
      expect(state.stability[p('b')]! - before).toBe(w.bundle.balance.taxLevels[taxLevel].stability);
    }
    expect(new Set(seen)).toEqual(new Set(['normal', 'high']));
  });

  test('it keeps a level for as long as the player has to', () => {
    const { w, s, p } = land({ wars: ['lord-other'] });
    let state = runTurn(w, s).state;
    expect(state.factions[1]!.taxLevel).toBe('high');
    state = runTurn(w, state).state;
    state.stability[p('b')] = 52;
    const seen: string[] = [];
    for (let turn = 0; turn < 5; turn++) { state = runTurn(w, state).state; seen.push(state.factions[1]!.taxLevel); }
    expect(seen).toEqual(['high', 'high', 'high', 'low', 'low']);
  });

  test('a country at peace that will owe money sends as many men home as it cannot feed', () => {
    const governed = (money: number, wars: string[] = []) => {
      const { w, s, corps, p } = land({ wars, money: { lord: money, me: 0 } });
      corps('lord', 'a', 10_000);
      corps('lord', 'b', 6000);
      corps('me', 'me', 20_000);
      const before = [...s.people];
      w.rules.ai.govern(w, s);
      return { men: s.corps.map(menOf), back: ['a', 'b', 'me'].map((id) => s.people[p(id)]! - before[p(id)]!), books: booksOf(w, s, 1) };
    };
    // 300 come in and 560 are owed: 26 of 56 men go. The player decides alone, and whoever is at war needs everybody.
    const cut = governed(0);
    expect(cut.men.map((men) => Math.round(men / 100))).toEqual([54, 32, 200]);
    expect(cut.back).toEqual([10_000 - cut.men[0]!, 6000 - cut.men[1]!, 0]);
    expect(cut.books.isShort).toBe(false);
    expect([governed(260), governed(0, ['lord-other'])].map(({ men }) => men)).toEqual([[10_000, 6000, 20_000], [10_000, 6000, 20_000]]);
    // Nobody is left with a corps without men, which no saved game may hold.
    const tiny = land({ money: { lord: -5000 } });
    for (const men of [10_000, 1, 2, 3]) tiny.corps('lord', 'a', men);
    tiny.w.rules.ai.govern(tiny.w, tiny.s);
    expect(tiny.s.corps.map(menOf)).toEqual([5000, 1, 1, 2]);
    // No more than half go in one turn, however large the debt.
    expect(governed(-5000).men).toEqual([5000, 3000, 20_000]);
  });

  test('foreign provinces are assimilated when two turns of wages and the costs are left', () => {
    const begun = (money: number) => {
      const { w, s, corps } = land({ cultures: { b: { other: 1 }, c: { one: 0.8, other: 0.2 }, me: { other: 1 } }, money: { lord: money } });
      corps('lord', 'a', 10_000);
      w.rules.ai.govern(w, s);
      return s.assimilation.flatMap((one, province) => (one ? [w.bundle.map.provinces[province]!.id] : []));
    };
    // 350 for the corps every turn, 50 for 10,000 foreign people.
    expect([begun(749), begun(750)]).toEqual([[], ['b']]);
  });
});
