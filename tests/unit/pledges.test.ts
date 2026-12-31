import { describe, expect, test } from 'vitest';
import { applyCommand, type Command } from '../../src/core/commands.ts';
import { drawWishes, pledgeTerms } from '../../src/core/pledges.ts';
import { changeOpinion } from '../../src/core/relations.ts';
import { changeHands, MAX_FACTIONS, type GameState, type TurnEvent } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { holdVotes, persuadeOffer } from '../../src/core/vote.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const [ME, VASSAL, X] = [0, 1, 2];
const BUILDABLE = ['city', 'wall', 'market', 'farm', 'barracks', 'stable', 'port'];
/** My vassal has three provinces besides its capital that do not want to join, for 1,800 each. */
const board = (more: Partial<Setup> = {}): TestGame => {
  const game = testGame({
    links: 'home-one one-two two-three three-cap cap-far', factions: { me: 'home', vassal: 'cap one two three', x: 'far' }, vassals: ['me-vassal'], money: { me: 100_000, vassal: 1000 },
    cultures: { one: { other: 1 }, two: { other: 1 }, three: { other: 1 } }, ...more,
  });
  game.s.turn = 10;
  game.w.bundle.balance.buildable = [...BUILDABLE];
  changeOpinion(game.w, game.s, ME, VASSAL, 60);
  game.corps('me', 'home', 60_000);
  return game;
};
/** The day of the vote; every province stands at `percent`, which makes them all say no. */
const voted = (percent = 43, more: Partial<Setup> = {}, ids = ['one', 'two', 'three']): TestGame => {
  const game = board(more);
  const { w, s, p } = game;
  w.rules = { ...w.rules, relations: { ...w.rules.relations, support: () => ({ percent, reasons: [] }) } };
  s.annexations = [{ by: ME, of: VASSAL, left: 0, perTurn: 360, prices: Object.fromEntries(ids.map((id) => [p(id), 1800])) }];
  s.consents = [{ by: ME, of: VASSAL }];
  holdVotes(w, s);
  return game;
};
const send = ({ w }: TestGame, s: GameState, command: Command) => applyCommand(w, s, command);
const moneyOf = (s: GameState) => [s.factions[ME]!.money, s.factions[VASSAL]!.money];
const isAbout = ({ type }: TurnEvent) => type.startsWith('pledge') || type === 'seceded' || type === 'riot';

describe('a vote that is still open', () => {
  test('lists who said no, with the price and what the people wish for', () => {
    const { s, p } = voted();
    expect(s.ballots).toMatchObject([{ by: ME, of: VASSAL, bought: 0, open: ['one', 'two', 'three'].map((id) => ({ province: p(id), percent: 43, price: 1800 })) }]);
    for (const { wishes } of s.ballots[0]!.open) expect(wishes.length).toBeGreaterThan(0);
  });

  test('is over with the turn', () => {
    const game = voted();
    const { state } = runTurn(game.w, game.s);
    expect(state.ballots).toEqual([]);
    expect(send(game, state, { type: 'persuade', province: game.p('one') }).problem).toBe('noBallot');
    expect(send(game, state, { type: 'pledge', province: game.p('one') }).problem).toBe('noBallot');
  });

  test('is over when the vassal leaves in the same turn, is let go, or a war with it begins', () => {
    const game = voted();
    expect(send(game, game.s, { type: 'releaseVassal', vassal: VASSAL }).state.ballots).toEqual([]);
    const leaving = board();
    leaving.s.annexations = [{ by: ME, of: VASSAL, left: 1, perTurn: 10, prices: { [leaving.p('one')]: 50 } }];
    leaving.s.factions[VASSAL]!.restless = 6;
    leaving.corps('vassal', 'cap', 90_000);
    const { state, events } = runTurn(leaving.w, leaving.s);
    expect(events.filter(({ type }) => type === 'voted' || type === 'vassalLeft').map(({ type }) => type)).toEqual(['voted', 'vassalLeft']);
    expect(state.ballots).toEqual([]);
    const chief = voted(43, { factions: { me: 'home', chief: 'cap one two three', x: 'far' }, chieftains: ['chief'], vassals: [], money: {} });
    expect(chief.s.ballots).toHaveLength(1);
    expect(send(chief, chief.s, { type: 'declareWar', on: 1 }).state.ballots).toEqual([]);
  });

  test('asking for the same land again leaves it as it is', () => {
    const game = voted();
    const { state, problem } = send(game, game.s, { type: 'annex', of: VASSAL, provinces: [game.p('one')] });
    expect(problem).toBeNull();
    expect(state.ballots[0]?.open.map(({ province }) => province)).toEqual(['two', 'three'].map(game.p));
  });
});

describe('paying more', () => {
  test('gets dearer from one province to the next, goes to the vassal and brings them at once', () => {
    const game = voted();
    let { s } = game;
    const paid: number[] = [];
    for (const id of ['one', 'two', 'three']) {
      const [mine, theirs] = moneyOf(s);
      const { state, events, problem } = send(game, s, { type: 'persuade', province: game.p(id) });
      expect([problem, events]).toEqual([null, [{ type: 'persuaded', by: ME, of: VASSAL, province: game.p(id), how: 'paid' }]]);
      paid.push(mine! - moneyOf(state)[0]!);
      expect(moneyOf(state)[1]! - theirs!).toBe(paid.at(-1));
      expect(state.owner[game.p(id)]).toBe(ME + 1);
      s = state;
    }
    expect(paid).toEqual([1440, 2520, 3600]);
    expect(s.ballots).toEqual([]);
    expect(s.history.changes.map(({ how }) => how)).toEqual(['joined', 'joined', 'joined']);
  });

  test('twenty points at most', () => {
    const problem = (percent: number) => { const game = voted(percent); return send(game, game.s, { type: 'persuade', province: game.p('one') }).problem; };
    expect([problem(31), problem(30)]).toEqual([null, 'tooAgainst']);
    const { w, s, p } = voted(31);
    expect(persuadeOffer(w, s, s.ballots[0]!, p('one'))).toEqual({ points: 20, cost: 5400 });
  });

  test('somebody without the money keeps what there is', () => {
    for (const money of [-5, 0, 1439]) {
      const game = voted();
      game.s.factions[ME]!.money = money;
      const { state, problem } = send(game, game.s, { type: 'persuade', province: game.p('one') });
      expect([problem, moneyOf(state)]).toEqual(['noMoney', [money, 1000]]);
    }
    const game = voted();
    game.s.factions[ME]!.money = 1440;
    expect(send(game, game.s, { type: 'persuade', province: game.p('one') }).state.factions[ME]!.money).toBe(0);
  });

  test('the last province ends the country, and the game when nobody else is left', () => {
    const game = voted(43, { links: 'home-one one-far', factions: { me: 'home far', vassal: 'one', x: '' } }, ['one']);
    game.s.factions[X]!.alive = false;
    game.corps('vassal', 'one', 2000);
    const { state, events } = send(game, game.s, { type: 'persuade', province: game.p('one') });
    expect(events.map(({ type }) => type)).toEqual(['persuaded', 'annexed', 'gameOver']);
    expect([state.outcome, state.factions[VASSAL]!.alive, state.ballots, state.corps.every(({ faction }) => faction === ME)]).toEqual(['won', false, [], true]);
  });
});

describe('what the people wish for', () => {
  const wishes = (game: TestGame, id: string) => Array.from({ length: 200 }, (_, seed) => drawWishes(game.w, { ...game.s, random: seed * 7919 }, game.p(id)));

  test('one to three buildings that are missing and can stand there, whatever they need first', () => {
    const game = board({ buildings: { one: ['market'], two: ['city'] } });
    const drawn = wishes(game, 'one');
    expect(new Set(drawn.map(({ length }) => length))).toEqual(new Set([1, 2, 3]));
    for (const list of drawn) {
      expect(new Set(list).size).toBe(list.length);
      expect(list).not.toContain('market');
      // There is no sea.
      expect(list).not.toContain('port');
      const { construction } = game.w.bundle.balance;
      list.forEach((building, i) => { const { needs } = construction[building]!; if (needs) expect(list.slice(0, i)).toContain(needs); });
    }
    expect(new Set(drawn.flat())).toEqual(new Set(['city', 'wall', 'farm', 'barracks', 'stable']));
    expect(wishes(game, 'two').some((list) => list.length === 1 && list[0] === 'wall')).toBe(true);
  });

  test('a coast may want a port', () => {
    const game = board({ seas: 'bay', seaLinks: 'one-bay' });
    expect(wishes(game, 'one').flat()).toContain('port');
  });

  test('a province that has everything wants nothing, and nothing can be promised', () => {
    const full = { buildings: { one: BUILDABLE } };
    expect(new Set(wishes(board(full), 'one').map(({ length }) => length))).toEqual(new Set([0]));
    const game = voted(43, full);
    expect(send(game, game.s, { type: 'pledge', province: game.p('one') }).problem).toBe('nothingToBuild');
  });
});

describe('a promise', () => {
  /** A province of mine whose people wait for a market (2 turns) and a city (4). */
  const promised = (more: Partial<Setup> = {}, at = 'one'): TestGame => {
    const game = board({ factions: { me: 'home one two three', vassal: 'cap', x: 'far' }, cultures: {}, ...more });
    game.s.pledges[game.p(at)] = { wishes: ['market', 'city'], left: 11 };
    return game;
  };
  const play = (game: TestGame, turns: number, change: (s: GameState, turn: number) => void = () => {}) => {
    let { s } = game;
    const events: TurnEvent[][] = [];
    for (let turn = 0; turn < turns; turn++) {
      change(s, turn);
      const result = runTurn(game.w, s);
      s = result.state;
      events.push(result.events.filter(isAbout));
    }
    return { s, events };
  };

  test('brings the province at once and costs nothing yet', () => {
    const game = voted(5);
    game.s.ballots[0]!.open[0]!.wishes = ['market', 'city'];
    expect(pledgeTerms(game.w, game.s, ME, ['market', 'city'])).toMatchObject({ turns: 11 });
    const { state, events } = send(game, game.s, { type: 'pledge', province: game.p('one') });
    expect(events).toEqual([{ type: 'persuaded', by: ME, of: VASSAL, province: game.p('one'), how: 'pledged' }]);
    expect([state.owner[game.p('one')], moneyOf(state), state.pledges[game.p('one')]]).toEqual([ME + 1, moneyOf(game.s), { wishes: ['market', 'city'], left: 11 }]);
    expect(state.ballots[0]?.open).toHaveLength(2);
  });

  test('is kept when all of it stands in time', () => {
    const game = promised();
    const one = game.p('one');
    const { s, events } = play(game, 11, (state, turn) => {
      if (turn === 5) state.buildings[one]!.push('city');
      if (turn === 10) state.works[one] = { building: 'market', left: 1, turns: 2, paid: 5 };
    });
    expect(events.map((list) => list.map(({ type }) => type))).toEqual([...Array(7).fill([]), ['pledgeDue'], [], [], ['pledgeKept']]);
    expect(events[7]).toEqual([{ type: 'pledgeDue', province: one, left: 3 }]);
    expect([s.pledges[one], s.owner[one]]).toEqual([null, ME + 1]);
  });

  test('that is broken costs the province in that turn, whoever stands guard', () => {
    const game = promised();
    const one = game.p('one');
    game.s.buildings[one]!.push('city');
    game.corps('me', 'one', 1000);
    const { s, events } = play(game, 11);
    expect(events.slice(0, 7).flat()).toEqual([]);
    expect(events[10]).toMatchObject([{ type: 'pledgeBroken', province: one, by: ME }, { type: 'seceded', province: one, from: [ME], provinces: [one] }]);
    expect([s.pledges[one], s.factions[s.owner[one]! - 1]?.isRebel]).toEqual([null, true]);
  });

  test('a capital only riots, and so does a province that cannot leave', () => {
    const capital = promised({}, 'home');
    capital.s.pledges[capital.p('home')]!.left = 1;
    const { s, events } = play(capital, 1);
    expect(events).toEqual([[{ type: 'pledgeBroken', province: capital.p('home'), by: ME }, { type: 'riot', province: capital.p('home') }]]);
    expect([s.stability[capital.p('home')], s.owner[capital.p('home')]]).toEqual([0, ME + 1]);

    const nobody = promised();
    nobody.w.bundle.campaign.rebels = null;
    nobody.s.pledges[nobody.p('one')]!.left = 1;
    const stays = play(nobody, 1);
    expect(stays.events).toEqual([[{ type: 'pledgeBroken', province: nobody.p('one'), by: ME }, { type: 'riot', province: nobody.p('one') }]]);
    expect([stays.s.stability[nobody.p('one')], stays.s.owner[nobody.p('one')]]).toEqual([1, ME + 1]);

    const full = promised();
    full.s.pledges[full.p('one')]!.left = 1;
    while (full.s.factions.length < MAX_FACTIONS) full.s.factions.push({ ...full.s.factions[X]!, id: `more-${full.s.factions.length}`, alive: false });
    expect(play(full, 1).s.stability[full.p('one')]).toBe(1);
  });

  test('waits while somebody else holds the province, and is over when it is lost', () => {
    const game = promised({ wars: ['me-x'] });
    const one = game.p('one');
    game.s.occupier[one] = X + 1;
    const { s, events } = play(game, 3);
    expect([events.flat(), s.pledges[one]?.left]).toEqual([[], 11]);
    changeHands(s, one, { owner: X + 1, occupier: 0 });
    expect(s.pledges[one]).toBeNull();
    expect(runTurn(game.w, s).events.filter(isAbout)).toEqual([]);
  });
});
