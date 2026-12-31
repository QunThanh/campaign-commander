import { describe, expect, test } from 'vitest';
import { applyCommand, type Command } from '../../src/core/commands.ts';
import { truceBetween, warBetween } from '../../src/core/diplomacy.ts';
import { opinionOf } from '../../src/core/relations.ts';
import { acceptCeasefire, compensation, leadOf, proposeCeasefire, proposeTerms, signTerms, termsProblem, valueOf } from '../../src/core/settlement.ts';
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
    return { land, capital: s.factions[side]!.capital, landPoints: Object.values(land).reduce((sum, one) => sum + one, 0), men: 0, killed: 0 };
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
