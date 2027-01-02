import { describe, expect, test } from 'vitest';
import { annexOffer, annexProblem, startAnnexation as start } from '../../src/core/annex.ts';
import { applyCommand, orderProblem, type Command } from '../../src/core/commands.ts';
import { lordOf, recentlyRefused } from '../../src/core/diplomacy.ts';
import { booksOf } from '../../src/core/economy.ts';
import { changeOpinion, opinionOf, owedBy } from '../../src/core/relations.ts';
import { fromSave, toSave } from '../../src/core/save.ts';
import { menOf, type GameState, type TurnEvent } from '../../src/core/state.ts';
import { swear } from '../../src/core/vassals.ts';
import { eliminate } from '../../src/core/peace.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const [ME, VASSAL, X, CHIEF] = [0, 1, 2, 3];
/** I hold a and b, my vassal c and d; x and a chieftain lie behind. With 30,000 men I am strong enough to keep it. */
const board = (more: Partial<Setup> = {}, opinion = 60, men = 30_000): TestGame => {
  const game = testGame({
    links: 'a-b b-c c-d d-x x-far b-h', factions: { me: 'a b', vassal: 'c d', x: 'x far', chief: 'h' }, chieftains: ['chief'], vassals: ['me-vassal'], money: { me: 100_000, vassal: 5000, x: 0 }, ...more,
  });
  game.s.turn = 10;
  game.corps('me', 'a', men);
  for (const other of [VASSAL, CHIEF]) changeOpinion(game.w, game.s, ME, other, opinion - 10);
  return game;
};
const send = ({ w }: TestGame, s: GameState, command: Command) => applyCommand(w, s, command);
const landOf = (s: GameState, of: number): number[] => s.owner.flatMap((owner, province) => (owner === of + 1 ? [province] : []));
/** A purchase of everything they have, by somebody they have said yes to. */
const started = (game: TestGame, of = VASSAL, provinces = landOf(game.s, of)): GameState => {
  const { state, problem } = send(game, { ...game.s, consents: [...game.s.consents, { by: ME, of }] }, { type: 'annex', of, provinces });
  expect(problem).toBeNull();
  return state;
};
const isAbout = ({ type }: TurnEvent) => type.startsWith('annex') || type === 'voted';
const play = ({ w }: TestGame, from: GameState, turns: number, change: (s: GameState) => void = () => {}): { s: GameState; events: TurnEvent[]; all: TurnEvent[] } => {
  let s = from;
  const all: TurnEvent[] = [];
  for (let i = 0; i < turns; i++) {
    const result = runTurn(w, s);
    s = result.state;
    all.push(...result.events);
    change(s);
  }
  return { s, events: all.filter(isAbout), all };
};

describe('the price', () => {
  const offer = (game: TestGame) => annexOffer(game.w, game.s, ME, VASSAL, landOf(game.s, VASSAL));
  /** 18,000 men and 12 points of land. */
  const worth30 = (more: Partial<Setup> = {}) => { const game = board(more, 10); game.corps('vassal', 'c', 18_000); return game; };

  test('300 money for a point of strength', () => {
    expect(offer(worth30())).toMatchObject({ total: 9000, perTurn: 1800, turns: 5 });
  });

  test('stays for every province what it was when they agreed, whatever is left of the country and however rich I am by then', () => {
    const game = board({ people: { a: 1_000_000 } });
    const { w, p } = game;
    w.rules = { ...w.rules, relations: { ...w.rules.relations, agreeChance: () => 1 } };
    const [c, d] = [p('c'), p('d')];
    const before = annexOffer(w, game.s, ME, VASSAL, [c, d]).prices;
    const { state } = send(game, game.s, { type: 'annex', of: VASSAL, provinces: [c] });
    expect(state.annexations[0]?.prices).toEqual({ [c]: before[c] });
    // C has joined, D is asked again; more people pay more taxes by then.
    const later: GameState = { ...state, annexations: [], owner: state.owner.map((owner, province) => (province === c ? ME + 1 : owner)), people: state.people.map((people) => people * 3) };
    const again = annexOffer(w, later, ME, VASSAL, [d]);
    expect(again.prices).toEqual({ [d]: before[d] });
    expect(again.total - before[d]!).toBeGreaterThanOrEqual(0);
    expect(again.total - before[d]!).toBeLessThan(5);
    // Without their word it is the price of today, and so for land they have won since.
    expect(annexOffer(w, { ...later, consents: [] }, ME, VASSAL, [d]).total).toBeGreaterThan(2 * before[d]!);
    expect(annexOffer(w, { ...later, consents: [{ by: ME, of: VASSAL, prices: {} }] }, ME, VASSAL, [d]).total).toBeGreaterThan(2 * before[d]!);
  });

  test('at least 40% of my income for 8 turns, whatever the taxes are now', () => {
    const rich = worth30({ people: { a: 1_000_000 } });
    expect(offer(rich)).toMatchObject({ total: 32_450, perTurn: 6490 });
    rich.s.factions[ME]!.taxLevel = 'low';
    expect(offer(rich).total).toBe(32_450);
  });

  test('every payment is rounded up, and the total is what they add up to', () => {
    const game = worth30();
    game.corps('vassal', 'c', 1001);
    expect(offer(game)).toMatchObject({ perTurn: 1861, total: 9305 });
  });

  test('what is missing counts the treasury and what 5 turns bring', () => {
    const game = worth30();
    game.corps('me', 'a', 7000);
    game.s.factions[ME]!.money = 1000;
    const { change } = booksOf(game.w, game.s, ME);
    expect(offer(game).missing).toBe(9000 - 1000 - 5 * change);
    // Nothing melts away of money that is meant for a purchase.
    game.s.factions[ME]!.money = 8500;
    expect(offer(game).missing).toBe(9000 - 8500 - 5 * change);
    game.s.factions[ME]!.money = 1_000_000;
    expect(offer(game).missing).toBe(0);
  });

  test('it stays what it was on the first day', () => {
    const game = board();
    const s = started(game);
    const first = s.annexations;
    expect(first).toEqual([{ by: ME, of: VASSAL, left: 5, perTurn: 720, prices: { [game.p('c')]: 3000, [game.p('d')]: 600 } }]);
    const { s: later } = play(game, s, 2, (now) => { now.people = now.people.map((people) => people * 5); });
    expect(later.annexations).toEqual([{ ...first[0], left: 3 }]);
  });
});

describe('what stands in the way', () => {
  const problem = (game: TestGame, of = VASSAL) => annexProblem(game.w, game.s, ME, of);

  test('only vassals and weaker chieftains who like us, next to us and at peace', () => {
    expect([problem(board()), problem(board(), CHIEF)]).toEqual([null, null]);
    expect([problem(board(), X), problem(board(), ME), problem(board(), 42)]).toEqual(['notVassal', 'badTarget', 'badTarget']);
    expect([problem(board({}, 59)), problem(board({}, 59), CHIEF)]).toEqual(['tooCold', 'tooCold']);
    expect(problem(board({ wars: ['x-vassal'] }))).toBe('theyAreAtWar');
    expect(problem(board({ wars: ['x-me'] }))).toBeNull();
    const strong = board({}, 60, 0);
    strong.corps('chief', 'h', 2000);
    expect(problem(strong, CHIEF)).toBe('notWeaker');
  });

  test('a vassal has to have served for 5 turns, a chieftain never', () => {
    const game = board();
    game.s.factions[VASSAL]!.sworn = 8;
    game.s.factions[CHIEF]!.sworn = 8;
    const at = (turn: number, of = VASSAL) => annexProblem(game.w, { ...game.s, turn }, ME, of);
    expect([at(12), at(13), at(12, CHIEF)]).toEqual(['newVassal', null, null]);
  });

  test('one buyer for one country, and stopping needs a purchase', () => {
    const game = board();
    game.s.annexations = [{ by: X, of: CHIEF, left: 3, perTurn: 5, prices: {} }];
    expect(problem(game, CHIEF)).toBe('alreadyAnnexing');
    expect(send(game, game.s, { type: 'stopAnnex', of: CHIEF }).problem).toBe('notAnnexing');
    expect(send(game, game.s, { type: 'annex', of: X, provinces: [game.p('x')] }).problem).toBe('notVassal');
  });

  test('touching counts the land of allies and vassals, and a common sea', () => {
    const apart = { links: 'a-b c-d x-far h-d', factions: { me: 'a b', vassal: 'c d', x: 'x far', chief: 'h' } };
    expect([problem(board(apart)), problem(board(apart), CHIEF)]).toEqual(['tooDistant', null]);
    expect(problem(board({ ...apart, seas: 'bay gulf', seaLinks: 'a-bay c-bay bay-gulf' }))).toBeNull();
    expect(problem(board({ ...apart, seas: 'bay gulf', seaLinks: 'a-bay c-gulf bay-gulf' }))).toBe('tooDistant');
    expect(problem(board({ ...apart, links: 'a-b c-d x-c x-far h-far', alliances: ['me-x'] }))).toBeNull();
  });
});

describe('5 turns of paying', () => {
  test('begun in turn 10, the land is mine when turn 15 begins', () => {
    const game = board();
    const s = started(game);
    const { s: before, events: none } = play(game, s, 4);
    expect([before.turn, before.annexations[0]?.left, before.factions[VASSAL]!.alive, none]).toEqual([14, 1, true, []]);
    const { s: after, events } = play(game, before, 1);
    expect([after.turn, after.annexations, after.factions[VASSAL]!.alive]).toEqual([15, [], false]);
    const both = ['c', 'd'].map(game.p);
    expect(events).toEqual([{ type: 'voted', by: ME, of: VASSAL, joined: both, against: [], percents: [expect.any(Number), expect.any(Number)] }, { type: 'annexed', by: ME, of: VASSAL, provinces: both, men: 0 }]);
    expect(['c', 'd'].map((id) => after.owner[game.p(id)])).toEqual([ME + 1, ME + 1]);
    expect(after.outcome).toBeNull();
  });

  test('exactly 5 payments are made, on top of the usual books', () => {
    // Too little for any of it to melt away.
    const [bought, not] = [board({ money: { me: 4000 } }, 60, 7000), board({ money: { me: 0 } }, 60, 7000)];
    const [one, other] = [play(bought, started(bought), 5).s, play(not, not.s, 5).s];
    expect(other.factions[ME]!.money + 4000 - one.factions[ME]!.money).toBe(5 * 720);
  });

  test('land, people, buildings and corps come over, the treasury does not', () => {
    const game = board({ buildings: { c: ['market', 'tower'] } });
    const theirs = game.corps('vassal', 'd', 5000, { wins: 2.5, homes: { [game.p('c')]: 5000 } });
    const s = started(game);
    const { s: before } = play(game, s, 4);
    before.factions[VASSAL]!.money = 77_777;
    before.works[game.p('d')] = { building: 'market', left: 9, turns: 9, paid: 5 };
    const { s: after } = play(game, before, 1);
    expect(after.corps.find(({ id }) => id === theirs.id)).toMatchObject({ faction: ME, number: 2, at: game.p('d'), wins: 2.5, homes: { [game.p('c')]: 5000 }, units: [{ class: 'foot', lag: 0, men: 5000 }], order: null });
    expect([after.buildings[game.p('c')], after.works[game.p('d')], after.factions[ME]!.capital]).toEqual([['market', 'tower'], null, game.p('a')]);
    expect(after.factions[ME]!.money).toBeLessThan(before.factions[ME]!.money + 2000);
    const grown = (state: GameState) => state.people[game.p('c')]!;
    expect(grown(after)).toBeGreaterThanOrEqual(grown(before));
  });

  test('corps at sea, in a siege and about to merge stay fit for use', () => {
    const game = board({ wars: ['me-x'], seas: 'bay', seaLinks: 'a-bay c-bay' });
    const [sailor, besieger, one, two] = [game.corps('vassal', 'bay', 1000), game.corps('vassal', 'd', 1500), game.corps('vassal', 'c', 1200), game.corps('vassal', 'c', 1100)];
    game.corps('x', 'x', 1500);
    game.s.annexations = [{ by: ME, of: VASSAL, left: 1, perTurn: 5, prices: { [game.p('c')]: 3, [game.p('d')]: 2 } }];
    Object.assign(besieger, { order: { type: 'attack', to: game.p('x') }, engaged: true });
    one.order = { type: 'merge', into: two.id };
    sailor.order = { type: 'move', to: game.p('a') };

    const { state } = runTurn(game.w, game.s);
    const mine = state.corps.filter(({ faction }) => faction === ME);
    expect(state.corps.some(({ faction }) => faction === VASSAL)).toBe(false);
    expect(new Set(mine.map(({ number }) => number)).size).toBe(mine.length);
    expect(menOf(mine.find(({ id }) => id === two.id)!)).toBe(2300);
    for (const corps of mine) {
      if (!corps.engaged) expect([corps.id, corps.order, orderProblem(game.w, state, corps, { type: 'defend' })]).toEqual([corps.id, null, null]);
      if (corps.engaged) expect(corps.order).toEqual({ type: 'attack', to: game.p('x') });
    }
    expect(fromSave(game.w.bundle, toSave(game.w.bundle, state))).toEqual({ state, problem: null });
  });

  test('occupied land comes over with its occupier', () => {
    const game = board({ wars: ['me-x'] });
    const { s } = play(game, started(game), 4);
    s.occupier[game.p('d')] = X + 1;
    const { s: after } = play(game, s, 1);
    expect([after.owner[game.p('d')], after.occupier[game.p('d')]]).toEqual([ME + 1, X + 1]);
  });

  test('at 60 it does not cool down by itself', () => {
    const game = board();
    const { s } = play(game, started(game), 4);
    expect([opinionOf(game.w, s, ME, VASSAL), opinionOf(game.w, s, ME, CHIEF)]).toEqual([60, 59]);
  });

  test('the last rival annexed wins the game', () => {
    const game = board({ links: 'a-b b-c c-d', factions: { me: 'a b', vassal: 'c d' }, chieftains: [] });
    const { s, all } = play(game, started(game), 5);
    expect([s.outcome, all.at(-1)]).toEqual(['won', { type: 'gameOver', outcome: 'won' }]);
  });
});

describe('asking first', () => {
  const ask = (game: TestGame, random: number, of = VASSAL) => send(game, { ...game.s, random }, { type: 'annex', of, provinces: landOf(game.s, of) });
  const answered = (game: TestGame, wanted: 'annexStarted' | 'annexRefused') => {
    for (let random = 1; random < 200; random++) {
      const result = ask(game, random);
      if (result.events[0]?.type === wanted) return result;
    }
    throw new Error(`never ${wanted}`);
  };

  test('about half of them agree at a friendliness of 60, nine of ten at 100', () => {
    const share = (opinion: number) => { const game = board({}, opinion); return Array.from({ length: 400 }, (_, seed) => ask(game, seed * 7919)).filter(({ events }) => events[0]?.type === 'annexStarted').length / 400; };
    expect(share(60)).toBeGreaterThan(0.42);
    expect(share(60)).toBeLessThan(0.58);
    expect(share(100)).toBeGreaterThan(0.84);
    expect(share(100)).toBeLessThan(0.96);
  });

  test('a refusal costs a ticket and nothing else, and they can be asked again after 5 turns', () => {
    const game = board({ tickets: { me: 2 } });
    const { state, events } = answered(game, 'annexRefused');
    expect(events).toEqual([{ type: 'annexRefused', by: ME, of: VASSAL }]);
    expect([state.factions[ME]!.tickets, state.factions[ME]!.money, state.annexations, state.consents]).toEqual([1, 100_000, [], []]);
    expect([14, 15].map((turn) => annexProblem(game.w, { ...state, turn }, ME, VASSAL))).toEqual(['tooSoon', null]);
    expect(recentlyRefused(state, ME, VASSAL)).toBe(true);
  });

  test('whoever has agreed is not asked again', () => {
    const { state } = answered(board({ tickets: { me: 2 } }), 'annexStarted');
    expect([state.consents, state.factions[ME]!.tickets]).toEqual([[{ by: ME, of: VASSAL, prices: expect.any(Object) }], 1]);
    const game = board({}, 60);
    game.s.consents = [{ by: ME, of: VASSAL }];
    for (let random = 1; random < 60; random++) expect(ask(game, random).events[0]?.type).toBe('annexStarted');
  });

  test('only land of theirs can be asked for, and some of it', () => {
    const game = board();
    const { p } = game;
    for (const provinces of [[], [p('a')], [p('c'), p('x')], [p('c'), p('c')], [99]]) expect([provinces, send(game, game.s, { type: 'annex', of: VASSAL, provinces }).problem]).toEqual([provinces, 'badTarget']);
  });

  test('a part of the land costs its part of the price, by its points', () => {
    const game = board({ links: 'a-b b-c c-d d-e e-g b-h', factions: { me: 'a b', vassal: 'c d e g', x: '', chief: 'h' }, buildings: { e: ['market'], g: ['farm'] } });
    const { w, s, p } = game;
    const offer = (...ids: string[]) => annexOffer(w, s, ME, VASSAL, ids.map(p));
    const whole = w.rules.relations.annexPrice(w, s, ME, VASSAL);
    expect(offer('c', 'd').total).toBe(Math.ceil((whole * 12) / 18 / 5) * 5);
    expect(offer('c', 'd', 'e', 'g').total).toBe(Math.ceil(whole / 5) * 5);
    const { prices, total } = offer('c', 'e');
    expect(Object.keys(prices).map(Number)).toEqual([p('c'), p('e')]);
    expect(Object.values(prices).reduce((sum, price) => sum + price, 0)).toBeCloseTo(total, 6);
    expect(prices[p('c')]! / prices[p('e')]!).toBeCloseTo(10 / 3, 9);
  });

  test('who agreed no longer has when it obeys somebody else, nobody, or is gone', () => {
    const agreed = (more: Partial<Setup> = {}) => { const game = board(more); game.s.consents = [{ by: ME, of: VASSAL }, { by: ME, of: CHIEF }]; return game; };
    const game = agreed();
    expect(send(game, game.s, { type: 'releaseVassal', vassal: VASSAL }).state.consents).toEqual([{ by: ME, of: CHIEF }]);
    expect(send(game, game.s, { type: 'declareWar', on: CHIEF }).state.consents).toEqual([{ by: ME, of: VASSAL }]);
    const other = agreed();
    swear(other.w, other.s, X, VASSAL, true);
    expect(other.s.consents).toEqual([{ by: ME, of: CHIEF }]);
    const dead = agreed();
    eliminate(dead.w, dead.s, CHIEF);
    expect(dead.s.consents).toEqual([{ by: ME, of: VASSAL }]);
    eliminate(dead.w, dead.s, ME);
    expect(dead.s.consents).toEqual([]);
  });
});

describe('who gets the money', () => {
  test('a vassal is paid what its lord pays, a chieftain is not', () => {
    const game = board({ money: { me: 3000, vassal: 0 } }, 60, 7000);
    const plain = play(game, game.s, 3).s;
    const bought = play(game, started(game), 3).s;
    const chief = play(game, started(game, CHIEF), 3).s;
    const change = (s: GameState, one: number) => s.factions[one]!.money - plain.factions[one]!.money;
    // Neither has so much that some of it melts away.
    expect([change(bought, ME), change(bought, VASSAL)]).toEqual([-3 * 720, 3 * 720]);
    expect([change(chief, ME), change(chief, CHIEF)]).toEqual([-3 * chief.annexations[0]!.perTurn, 0]);
  });
});

describe('what goes wrong', () => {
  const stopped = (why: string, of = VASSAL) => ({ type: 'annexStopped', by: ME, of, why });

  test('wages come first, and too little money ends it', () => {
    const game = board({ money: { me: 0 } }, 60, 5000);
    // Income 252 with trade and tribute, wages 175: not enough for 720.
    const { s, all } = play(game, started(game), 1);
    expect(all.filter(({ type }) => type === 'annexStopped' || type === 'deserted')).toEqual([stopped('money')]);
    expect([s.annexations, lordOf(s, VASSAL), s.factions[ME]!.money]).toEqual([[], ME, 77]);
  });

  test('with money for one of two, the older one goes on', () => {
    const game = board({ money: { me: 1510 } });
    const s = started({ ...game, s: started(game, CHIEF) });
    expect(s.annexations.map(({ of }) => of)).toEqual([CHIEF, VASSAL]);
    const books = booksOf(game.w, s, ME);
    expect(books).toMatchObject({ annexation: s.annexations[0]!.perTurn, stopsAnnexing: true });
    const { s: after, events } = play(game, s, 1);
    expect(events).toEqual([stopped('money')]);
    expect(after.annexations.map(({ of, left }) => [of, left])).toEqual([[CHIEF, 4]]);
    expect(after.factions[ME]!.money).toBe(1510 + books.change);
  });

  test('a war of its own makes it wait', () => {
    const game = board();
    const s = started(game);
    const war = { sides: [X, VASSAL] as [number, number], since: 10, stakes: testGame({ links: 'q', factions: { q: 'q', r: '' }, wars: ['q-r'] }).s.wars[0]!.stakes, helpers: [[], []], quiet: [0, 0] } as GameState['wars'][number];
    s.wars = [war];
    expect(booksOf(game.w, s, ME)).toMatchObject({ annexation: 0, stopsAnnexing: false });
    const { s: waiting } = play(game, s, 3);
    expect(waiting.annexations[0]?.left).toBe(5);
    waiting.wars = [];
    expect(play(game, waiting, 1).s.annexations[0]?.left).toBe(4);
  });

  test('below 60 it ends', () => {
    const game = board();
    const s = started(game);
    changeOpinion(game.w, s, ME, VASSAL, -1);
    expect(play(game, s, 1).events).toEqual([stopped('cold')]);
  });

  test('stopping it loses the money and keeps the vassal', () => {
    const game = board();
    const { s } = play(game, started(game), 3);
    const { state, events } = send(game, s, { type: 'stopAnnex', of: VASSAL });
    expect([events, state.annexations, lordOf(state, VASSAL), state.factions[ME]!.money]).toEqual([[stopped('cancelled')], [], ME, s.factions[ME]!.money]);
  });

  test('a chieftain can be bought without an alliance', () => {
    const game = board();
    const troops = game.corps('chief', 'h', 1000);
    const { s, events } = play(game, started(game, CHIEF), 8);
    expect(events).toEqual([{ type: 'voted', by: ME, of: CHIEF, joined: [game.p('h')], against: [], percents: [expect.any(Number)] }, { type: 'annexed', by: ME, of: CHIEF, provinces: [game.p('h')], men: 1000 }]);
    expect(s.corps.find(({ id }) => id === troops.id)?.faction).toBe(ME);
  });

  test('a chieftain whose seat falls is lost to the buyer', () => {
    const game = board({ links: 'a-b b-c c-d d-x x-far b-h h-far', wars: ['x-chief'] });
    game.s.annexations = [{ by: ME, of: CHIEF, left: 3, perTurn: 5, prices: { [game.p('h')]: 15 } }];
    game.corps('x', 'far', 40_000, { order: { type: 'attack', to: game.p('h') } });
    const { events, s } = play(game, game.s, 1);
    expect(s.owner[game.p('h')]).toBe(X + 1);
    expect(events).toEqual([stopped('lost', CHIEF)]);
  });

  test('declaring war on a chieftain ends the purchase', () => {
    const game = board();
    const { state, events } = send(game, started(game, CHIEF), { type: 'declareWar', on: CHIEF });
    expect([state.annexations, events.filter(isAbout)]).toEqual([[], [stopped('cancelled', CHIEF)]]);
  });

  test('what is still owed', () => {
    const game = board();
    const s = started(game);
    expect([owedBy(s, ME), owedBy(s, X), owedBy(play(game, s, 3).s, ME)]).toEqual([3600, 0, 1440]);
    expect(start(game.w, s, ME, VASSAL, landOf(s, VASSAL))).toBe('alreadyAnnexing');
  });
});
