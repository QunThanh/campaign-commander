import { describe, expect, test } from 'vitest';
import { applyCommand, type Command } from '../../src/core/commands.ts';
import { truceBetween, warBetween } from '../../src/core/diplomacy.ts';
import { opinionOf } from '../../src/core/relations.ts';
import { bestTerms } from '../../packs/rules/co-ban/ai.ts';
import { acceptCeasefire, compensation, leadOf, proposeCeasefire, proposeTerms, receiverOf, signTerms, termsProblem, valueOf } from '../../src/core/settlement.ts';
import type { GameState, Terms } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const [ME, FOE, THIRD] = [0, 1, 2];
/** a, b, x and y are worth 3 points each, c, d, z and w 2; the capitals home and seat 10. */
const board = (more: Partial<Setup> = {}): TestGame => testGame({
  links: 'home-a a-b b-c c-d d-x x-y y-z z-w w-seat seat-far', factions: { me: 'home a b c d', foe: 'seat x y z w', third: 'far' }, wars: ['me-foe'],
  buildings: { a: ['tower'], b: ['tower'], x: ['tower'], y: ['tower'] }, money: { me: 5000, foe: 5000, third: 5000 }, ...more,
});
/** Gives provinces into the hands of an enemy, and puts the stakes of the war in order as if it had begun with the board as it is. */
const hold = ({ s, p }: TestGame, by: number, ids: string): void => { for (const id of ids.split(' ').filter(Boolean)) s.occupier[p(id)] = by + 1; };
const stakes = (game: TestGame): void => {
  const { w, s } = game;
  s.wars = s.wars.map((war) => ({ ...war, stakes: war.sides.map((side) => {
    const land = Object.fromEntries(s.owner.flatMap((owner, i) => (owner === side + 1 ? [[i, w.rules.peace.provincePoints(w, s, i, s.factions[side]?.capital === i)]] : [])));
    return { land, capital: s.factions[side]!.capital, landPoints: Object.values(land).reduce((sum, one) => sum + one, 0), men: 0, killed: 0, killedBy: {} };
  }) as typeof war.stakes }));
};
const moneyOf = (s: GameState) => s.factions.map(({ money }) => money);
const send = ({ w }: TestGame, s: GameState, command: Command) => applyCommand(w, s, command);
const terms = (more: Partial<Terms> = {}): Terms => ({ take: [], give: [], money: 0, ...more });

describe('a white peace', () => {
  test('who has lost more land to the other pays 300 for each point of the difference', () => {
    const cases: [string, string, [number, number, number], number | null, number][] = [
      ['a b', 'x', [4100, 5900, 5000], ME, 900], ['a', 'x y', [5900, 4100, 5000], FOE, 900], ['a', 'x', [5000, 5000, 5000], null, 0], ['', '', [5000, 5000, 5000], null, 0],
    ];
    for (const [theirs, ours, money, payer, paid] of cases) {
      const game = board();
      const { w, s } = game;
      hold(game, FOE, theirs);
      hold(game, ME, ours);
      // Whatever an ally or a third country holds is not part of it.
      hold(game, THIRD, 'z');
      if (payer === ME) expect(compensation(w, s, ME, FOE)).toEqual({ payer, money: 900 });
      const owner = [...s.owner];
      expect(acceptCeasefire(w, s, FOE, ME)).toEqual([{ type: 'ceasefire', sides: [FOE, ME], payer, money: paid }]);
      expect([moneyOf(s), s.owner, s.occupier.filter((one) => one === ME + 1 || one === FOE + 1), warBetween(s, ME, FOE), truceBetween(s, ME, FOE)]).toEqual([money, owner, [], undefined, true]);
      expect(s.truces[0]?.until).toBe(s.turn + w.bundle.balance.peace.truceTurns);
    }
  });

  test('nobody pays more than it has, and who is in debt pays nothing', () => {
    const paid = (money: number) => {
      const game = board({ money: { me: money, foe: 1000 } });
      hold(game, FOE, 'a b');
      const [event] = acceptCeasefire(game.w, game.s, ME, FOE);
      return [event && 'money' in event ? event.money : null, ...moneyOf(game.s).slice(0, 2)];
    };
    expect([paid(500), paid(0), paid(-200)]).toEqual([[500, 0, 1500], [0, 0, 1000], [0, -200, 1000]]);
  });

  test('two countries of the computer pay as well, and the one that asks spends a ticket', () => {
    const game = board({ wars: ['foe-third'], tickets: { foe: 1, third: 1 } });
    hold(game, THIRD, 'x');
    game.w.rules = { ...game.w.rules, peace: { ...game.w.rules.peace, ceasefireChance: () => 1 } };
    expect(proposeCeasefire(game.w, game.s, FOE, THIRD)).toEqual([{ type: 'ceasefire', sides: [FOE, THIRD], payer: FOE, money: 900 }]);
    expect([moneyOf(game.s), game.s.factions[FOE]!.tickets, game.s.factions[THIRD]!.tickets]).toEqual([[5000, 4100, 5900], 0, 1]);
  });
});

describe('a negotiated peace', () => {
  test('the more is asked beyond what was won, the less likely it is accepted', () => {
    const { w, s } = board();
    const chance = (value: number, lead = 8) => w.rules.peace.termsChance(w, s, ME, FOE, value, lead);
    expect([3, 8, 12, 40].map((value) => Math.round(chance(value) * 100))).toEqual([65, 50, 38, 5]);
    expect(Math.round(chance(-60) * 100)).toBe(95);
  });

  test('what is won and what is asked are counted in points', () => {
    const game = board();
    const { w, s, p } = game;
    stakes(game);
    hold(game, ME, 'x y');
    hold(game, FOE, 'c');
    const [war] = s.wars;
    expect([leadOf(w, s, war!, ME), leadOf(w, s, war!, FOE)]).toEqual([4, -4]);
    const wish = terms({ take: [p('x'), p('y')], give: [p('c')], money: -600 });
    expect(valueOf(w, s, war!, ME, wish)).toBe(3 + 3 - 2 - 2);
  });

  test('land and money change hands, everything else goes back, and nobody pays for occupied land', () => {
    const game = board();
    const { w, s, p } = game;
    hold(game, ME, 'x seat z');
    hold(game, FOE, 'a b');
    const before = opinionOf(w, s, ME, FOE);
    expect(signTerms(w, s, ME, FOE, terms({ take: [p('x'), p('seat')], give: [p('a')], money: 700 }))).toEqual([{ type: 'settled', by: ME, with: FOE, take: [p('x'), p('seat')], give: [p('a')], money: 700 }]);
    expect([p('x'), p('seat'), p('z'), p('a'), p('b')].map((province) => s.owner[province])).toEqual([ME + 1, ME + 1, FOE + 1, FOE + 1, ME + 1]);
    expect(s.occupier.every((one) => one === 0)).toBe(true);
    expect(moneyOf(s)).toEqual([5700, 4300, 5000]);
    expect([opinionOf(w, s, ME, FOE) - before, s.wars, truceBetween(s, ME, FOE), s.owner[s.factions[FOE]!.capital]]).toEqual([-20, [], true, FOE + 1]);
    const paying = board();
    signTerms(paying.w, paying.s, ME, FOE, terms({ money: -700 }));
    expect([moneyOf(paying.s), opinionOf(paying.w, paying.s, ME, FOE)]).toEqual([[4300, 5700, 5000], before]);
  });

  test('why terms cannot be offered', () => {
    const problem = (more: (game: TestGame) => Partial<Terms> | void, setup: Partial<Setup> = {}) => {
      const game = board(setup);
      stakes(game);
      const wish = terms(more(game) ?? {});
      return termsProblem(game.w, game.s, ME, FOE, wish);
    };
    expect(problem(() => {})).toBeNull();
    expect(problem(() => {}, { wars: [] })).toBe('notAtWar');
    expect(problem((game) => hold(game, ME, 'seat x y z w'))).toBe('mayDemand');
    expect(problem(({ p }) => ({ take: [p('x')] }))).toBe('notTheirs');
    expect(problem((game) => { hold(game, ME, 'x'); return { take: [game.p('x'), game.p('x')] }; })).toBe('notTheirs');
    expect(problem(({ p }) => ({ give: [p('a')] }))).toBe('notOurs');
    // The third country holds it, so the foe cannot get it.
    expect(problem((game) => { hold(game, THIRD, 'a'); return { give: [game.p('a')] }; })).toBe('notOurs');
    expect(problem((game) => { hold(game, FOE, 'home'); return { give: [game.p('home')] }; }, { factions: { me: 'home', foe: 'seat x y z w a b c d', third: 'far' } })).toBe('landLeft');
    expect(problem(() => ({ money: 0.5 }))).toBe('badMoney');
    expect([problem(() => ({ money: 5000 })), problem(() => ({ money: 5001 })), problem(() => ({ money: -5001 }))]).toEqual([null, 'money', 'money']);
    expect([problem(() => ({ money: 1 }), { money: { foe: -10 } }), problem(() => ({ money: -1 }), { money: { me: -10 } })]).toEqual(['money', 'money']);
    expect(problem(({ s }) => { s.refusals = [{ sides: [ME, FOE], until: 9 }]; })).toBe('tooSoon');
    expect(problem(() => {}, { tickets: { me: 0 } })).toBe('noTicket');
  });

  test('the last province of the other one cannot be asked for', () => {
    const game = board({ factions: { me: 'home a b c d x y z w', foe: 'seat', third: 'far' } });
    stakes(game);
    game.w.bundle.balance.peace.demandAt = 2;
    hold(game, ME, 'seat');
    expect(termsProblem(game.w, game.s, ME, FOE, terms({ take: [game.p('seat')] }))).toBe('landLeft');
  });

  test('the player offers it with a command; whoever is refused waits for both kinds of peace', () => {
    const outcomes = new Set<string>();
    for (let seed = 0; seed < 40; seed++) {
      const game = board({ tickets: { me: 2 } });
      stakes(game);
      hold(game, ME, 'x');
      game.s.random = seed * 7919;
      const { state, events, problem } = send(game, game.s, { type: 'negotiate', to: FOE, terms: terms({ take: [game.p('x')] }) });
      expect([problem, state.factions[ME]!.tickets]).toEqual([null, 1]);
      outcomes.add(events.map(({ type }) => type).join());
      if (events[0]?.type === 'settled') continue;
      expect(events).toEqual([{ type: 'ceasefireOffered', by: ME, to: FOE, refused: true, terms: terms({ take: [game.p('x')] }) }]);
      expect(send(game, state, { type: 'proposeCeasefire', to: FOE }).problem).toBe('tooSoon');
      expect(send(game, state, { type: 'negotiate', to: FOE, terms: terms() }).problem).toBe('tooSoon');
    }
    expect(outcomes).toEqual(new Set(['settled', 'ceasefireOffered']));
  });
});

describe('an offer to the player', () => {
  const offered = (wish: (game: TestGame) => Terms, more: Partial<Setup> = {}) => {
    const game = board(more);
    stakes(game);
    hold(game, FOE, 'a b');
    expect(proposeTerms(game.w, game.s, FOE, ME, wish(game))).toMatchObject([{ type: 'ceasefireOffered', by: FOE, to: ME, refused: false }]);
    expect(proposeTerms(game.w, game.s, FOE, ME, wish(game))).toEqual([]);
    return game;
  };
  const answer = (game: TestGame, accept: boolean) => send(game, game.s, { type: 'answerCeasefire', from: FOE, accept });

  test('is signed as it was made', () => {
    const game = offered(({ p }) => terms({ take: [p('a')], money: 2000 }));
    const { state, events } = answer(game, true);
    expect(events).toEqual([{ type: 'settled', by: FOE, with: ME, take: [game.p('a')], give: [], money: 2000 }]);
    expect([state.owner[game.p('a')], state.owner[game.p('b')], state.occupier[game.p('b')], moneyOf(state), state.peaceOffers]).toEqual([FOE + 1, ME + 1, 0, [3000, 7000, 5000], []]);
  });

  test('is looked at again when it is accepted: what cannot be given is told, and nothing is signed', () => {
    const game = offered(({ p }) => terms({ take: [p('a')], money: 2000 }));
    game.s.factions[ME]!.money = 1000;
    const { state, problem } = answer(game, true);
    expect([problem, state.wars.length, state.peaceOffers.length, moneyOf(state)]).toEqual(['money', 1, 1, [1000, 5000, 5000]]);
    game.s.factions[ME]!.money = 5000;
    // Freed in the meantime: they do not hold it any more.
    game.s.occupier[game.p('a')] = 0;
    expect([answer(game, true).problem, answer(game, true).state.wars.length]).toEqual(['notTheirs', 1]);
    // Neither tickets nor the wait after a refusal matter for an answer.
    game.s.occupier[game.p('a')] = FOE + 1;
    game.s.factions[ME]!.tickets = game.s.factions[FOE]!.tickets = 0;
    expect(answer(game, true).problem).toBeNull();
  });

  test('to refuse it and to say nothing are the same', () => {
    const game = offered(() => terms({ money: 100 }));
    const said = answer(game, false).state;
    const silent = runTurn(game.w, game.s).state;
    for (const state of [said, silent]) expect([state.peaceOffers, state.wars.length, state.refusals.map(({ sides }) => sides)]).toEqual([[], 1, [[FOE, ME]]]);
    expect(proposeTerms(game.w, said, FOE, ME, terms())).toEqual([]);
  });
});

describe('peace for a side of several countries', () => {
  const PAL = 3;
  /** `pal` helps the player, and what both have earned is fixed: 10 points, half of them each. */
  const party = (more: Partial<Setup> = {}): TestGame => {
    const game = board({
      links: 'home-a a-b b-c c-d d-x x-y y-z z-w w-seat seat-far pal-z pal-home', factions: { me: 'home a b c d', foe: 'seat x y z w', third: 'far', pal: 'pal' },
      money: { me: 5000, foe: 5000, third: 5000, pal: 0 }, alliances: ['me-pal'], helpers: ['me-foe:pal'], ...more,
    });
    stakes(game);
    return game;
  };
  const earn = ({ s }: TestGame, mine: number, pals: number) => Object.assign(s.wars[0]!.stakes[1], { men: 40_000, killed: (mine + pals) * 1000, killedBy: { [PAL]: pals * 1000 } });

  test('the example of the design: everybody is paid for the land it holds', () => {
    const paid = (money: number) => {
      const game = party({ money: { me: 0, foe: money, third: 0, pal: 0 }, buildings: { a: [], x: ['tower'], y: [], z: [], w: [] } });
      const { w, s } = game;
      w.bundle.balance.peace.provinceBase = 1;
      hold(game, ME, 'x y');
      hold(game, PAL, 'z w');
      hold(game, FOE, 'a');
      expect(compensation(w, s, ME, FOE)).toEqual(compensation(w, s, FOE, ME));
      const { payer, money: all, shares } = compensation(w, s, ME, FOE);
      const events = acceptCeasefire(w, s, ME, FOE);
      expect(events).toEqual([{ type: 'ceasefire', sides: [ME, FOE], payer, money: all, shares, resting: [PAL] }]);
      return [payer, all, moneyOf(s)];
    };
    expect(paid(5000)).toEqual([FOE, 1200, [720, 3800, 0, 480]]);
    expect(paid(600)).toEqual([FOE, 600, [360, 0, 0, 240]]);
    // What is left over by rounding belongs to the main country.
    expect(paid(601)).toEqual([FOE, 601, [361, 0, 0, 240]]);
  });

  test('the main country pays alone', () => {
    const game = party({ money: { me: 5000, foe: 0, third: 0, pal: 5000 } });
    hold(game, FOE, 'a b');
    acceptCeasefire(game.w, game.s, FOE, ME);
    expect(moneyOf(game.s)).toEqual([3200, 1800, 0, 5000]);
  });

  test('each keeps what it occupies', () => {
    const game = party();
    const { w, s, p } = game;
    hold(game, ME, 'x');
    hold(game, PAL, 'z w');
    earn(game, 5, 5);
    const wish = terms({ take: [p('x'), p('z')], money: 600, helped: [{ faction: PAL, money: 300 }] });
    expect([termsProblem(w, s, ME, FOE, wish), receiverOf(s, p('z')), receiverOf(s, p('x'))]).toEqual([null, PAL, ME]);
    const before = opinionOf(w, s, PAL, FOE);
    expect(signTerms(w, s, ME, FOE, wish)).toEqual([{ type: 'settled', by: ME, with: FOE, take: [p('x'), p('z')], give: [], money: 600, helped: [{ faction: PAL, money: 300 }], lands: [{ faction: PAL, provinces: [p('z')] }], resting: [PAL] }]);
    expect(['x', 'z', 'w'].map((id) => [s.owner[p(id)], s.occupier[p(id)]])).toEqual([[ME + 1, 0], [PAL + 1, 0], [FOE + 1, 0]]);
    expect([moneyOf(s), truceBetween(s, PAL, FOE), opinionOf(w, s, PAL, FOE) - before]).toEqual([[5600, 4100, 5000, 300], true, -20]);
  });

  test('land that is given goes to whoever of the other side holds it', () => {
    const game = party();
    const { w, s, p } = game;
    hold(game, PAL, 'z');
    hold(game, ME, 'x');
    signTerms(w, s, FOE, ME, terms({ give: [p('x'), p('z')] }));
    expect([s.owner[p('x')], s.owner[p('z')]]).toEqual([ME + 1, PAL + 1]);
  });

  test('a helper gets no more than its points, the main country may ask for more', () => {
    const game = party();
    const { w, s, p } = game;
    hold(game, ME, 'x y');
    hold(game, PAL, 'z w');
    const problem = (more: Partial<Terms>) => termsProblem(w, s, ME, FOE, terms(more));
    // Each province it holds is worth 2.
    expect([problem({ take: [p('z'), p('w')] }), problem({ take: [p('z'), p('w')], helped: [{ faction: PAL, money: 300 }] }), problem({ take: [p('z')], helped: [{ faction: PAL, money: 600 }] })]).toEqual([null, 'points', null]);
    expect(problem({ take: [p('x'), p('y')], money: 4000 })).toBeNull();
    expect([problem({ money: -1, helped: [{ faction: PAL, money: 1 }] }), problem({ helped: [{ faction: PAL, money: -1 }] }), problem({ helped: [{ faction: THIRD, money: 1 }] }), problem({ money: 4500, helped: [{ faction: PAL, money: 501 }] })]).toEqual(['badMoney', 'badMoney', 'badMoney', 'money']);
  });

  test('the last province counts by whom it goes to', () => {
    const game = party({ factions: { me: 'home', foe: 'seat x y z w a b c d', third: 'far', pal: 'pal' } });
    hold(game, FOE, 'home');
    hold(game, PAL, 'z');
    // What a helper gets does not save the main country.
    expect(termsProblem(game.w, game.s, ME, FOE, terms({ take: [game.p('z')], give: [game.p('home')] }))).toBe('landLeft');
  });

  test('the lead and the value are those of the whole side', () => {
    const game = party();
    const { w, s, p } = game;
    earn(game, 4, 6);
    const war = s.wars[0]!;
    expect([leadOf(w, s, war, ME), leadOf(w, s, war, FOE)].map((one) => Math.round(one * 1e6) / 1e6)).toEqual([10, -10]);
    hold(game, PAL, 'z');
    expect(valueOf(w, s, war, ME, terms({ take: [p('z')], money: 300, helped: [{ faction: PAL, money: 600 }] }))).toBe(2 + 1 + 2);
  });

  test('the computer asks for nothing a helper has no points for', () => {
    const game = party();
    const { w, s, p } = game;
    hold(game, ME, 'x y');
    hold(game, PAL, 'z w');
    const wish = bestTerms(w, s, s.wars[0]!, ME, false);
    expect([...wish!.take].sort((a, b) => a - b)).toEqual(['x', 'y', 'z', 'w'].map(p));
    // The points for the land were lost to men the other one has killed.
    w.rules = { ...w.rules, peace: { ...w.rules.peace, score: (_w, _s, _war, country) => ({ progress: 0.1, points: country === ME ? 10 : country === PAL ? 3 : 0 }) } };
    const less = bestTerms(w, s, s.wars[0]!, ME, false);
    expect(less!.take.filter((province) => s.occupier[province] === PAL + 1)).toHaveLength(1);
    expect(termsProblem(w, s, ME, FOE, less!)).toBeNull();
  });
});
