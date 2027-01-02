import { describe, expect, test } from 'vitest';
import { applyCommand, type Command } from '../../src/core/commands.ts';
import { isOpen } from '../../src/core/council.ts';
import { truceBetween, warBetween } from '../../src/core/diplomacy.ts';
import { declareWar, demandProblem, eliminate, signPeace } from '../../src/core/peace.ts';
import { effortProblem } from '../../src/core/relations.ts';
import { acceptCeasefire, proposeCeasefire, proposeTerms, signTerms } from '../../src/core/settlement.ts';
import { pointsOf } from '../../src/core/spoils.ts';
import { menOf, type GameState, type Parley, type Terms, type Demand } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { shippedRules, testGame, type Setup, type TestGame } from '../helpers/world.ts';

const [ME, LEAD, FOE, PAL] = [0, 1, 2, 3];
/** The player helps `lead` against `foe`; `pal` does as well when it is asked for. */
const board = (more: Partial<Setup> = {}, withPal = false): TestGame => {
  const game = testGame({
    links: 'home-x lead-x lead-y x-y y-z x-seat z-seat pal-z home-lead', factions: { me: 'home', lead: 'lead', foe: 'seat x y z', pal: 'pal' },
    alliances: ['me-lead', 'lead-pal'], tickets: { lead: 3, foe: 3 }, money: { me: 0, lead: 0, foe: 1000, pal: 0 }, ...more,
  });
  const { w, s } = game;
  game.corps('foe', 'seat', 30_000);
  declareWar(w, s, LEAD, FOE, []);
  s.calls = [];
  const helper = (faction: number) => ({ faction, men: 1000, lost: 0, against: 0 });
  s.wars[0]!.helpers = [[helper(ME), ...(withPal ? [helper(PAL)] : [])], []];
  s.random = 11;
  const { ai: _, ...rules } = shippedRules();
  game.w.rules = {
    ...game.w.rules, ...rules, ai: { ...game.w.rules.ai, claims: shippedRules().ai.claims, shares: shippedRules().ai.shares },
    peace: { ...rules.peace, ceasefireChance: () => 1, termsChance: () => 1 }, relations: { ...rules.relations, peaceVote: () => ({ chance: 1, reasons: [] }) },
  };
  return game;
};
const earn = (game: TestGame, mine: number, leads: number) => Object.assign(game.s.wars[0]!.stakes[1], { killed: (mine + leads) * 1000, killedBy: { [ME]: mine * 1000 } });
const terms = (more: Partial<Terms> = {}): Terms => ({ take: [], give: [], money: 0, ...more });
const send = ({ w }: TestGame, s: GameState, command: Command) => applyCommand(w, s, command);
const answer = (more: Partial<Extract<Command, { type: 'answerParley' }>> = {}): Command => ({ type: 'answerParley', by: LEAD, on: FOE, accept: true, ...more });
const parley = (kind: Parley['kind'], more: Partial<Parley> = {}): Parley => ({ by: LEAD, on: FOE, kind, terms: null, demand: null, isAnswer: false, ...more });

describe('a country the player helps wants to end its war', () => {
  test('it waits a turn for the player before it asks, and spends no ticket yet', () => {
    const game = board();
    const { w, s, p } = game;
    expect([proposeCeasefire(w, s, LEAD, FOE), s.parleys, s.factions[LEAD]!.tickets]).toEqual([[], [parley('white')], 3]);
    // Once is enough.
    expect([proposeCeasefire(w, s, LEAD, FOE), proposeCeasefire(w, s, FOE, LEAD), s.parleys.length]).toEqual([[], [], 1]);
    const other = board();
    other.s.occupier[p('x')] = LEAD + 1;
    const wish = terms({ take: [p('x')] });
    proposeTerms(other.w, other.s, LEAD, FOE, wish);
    expect([other.s.parleys, other.s.wars.length]).toEqual([[parley('terms', { terms: wish })], 1]);
  });

  test('and when the enemy has asked it answers after the player', () => {
    const { w, s, p } = board();
    s.occupier[p('x')] = ME + 1;
    const events = proposeTerms(w, s, FOE, LEAD, terms({ give: [p('x')], money: -100 }));
    expect(events).toMatchObject([{ type: 'ceasefireOffered', refused: false }]);
    expect(s.parleys).toEqual([parley('terms', { terms: terms({ take: [p('x')], money: 100 }), isAnswer: true })]);
    expect([s.factions[FOE]!.tickets, s.wars.length]).toEqual([2, 1]);
  });

  test('without the player nobody waits', () => {
    const { w, s } = board();
    s.wars[0]!.helpers[0][0]!.faction = PAL;
    expect(proposeCeasefire(w, s, LEAD, FOE).map(({ type }) => type)).toEqual(['council', 'ceasefire']);
    expect(s.parleys).toEqual([]);
  });

  test('a winner of the computer lets the player choose as well', () => {
    const game = board({ thinking: true }, true);
    const { w, s, p } = game;
    w.rules = shippedRules();
    w.bundle.balance.peace.demandAt = 0.05;
    s.turn = 2;
    earn(game, 12, 12);
    expect(w.rules.ai.diplomacy(w, s).filter(({ type }) => type === 'peace')).toEqual([]);
    const [found] = s.parleys;
    expect(found).toMatchObject({ by: LEAD, on: FOE, kind: 'demand', terms: null, isAnswer: false });
    const { demand } = found!;
    // The player comes first: it has the seat, which costs most.
    expect(demand!.shares![0]).toMatchObject({ faction: ME, provinces: expect.arrayContaining([p('x')]) });
    expect(demandProblem(w, s, s.wars[0]!, LEAD, demand!)).toBeNull();
  });
});

describe('the answer of the player', () => {
  test('yes: the side has agreed, and the enemy is asked', () => {
    const game = board();
    proposeCeasefire(game.w, game.s, LEAD, FOE);
    const { state, events } = send(game, game.s, answer());
    expect(events.map(({ type }) => type)).toEqual(['council', 'ceasefire']);
    expect([state.parleys, state.wars, state.factions[LEAD]!.tickets]).toEqual([[], [], 2]);
    expect(send(game, state, answer()).problem).toBe('noOffer');
  });

  test('it may share otherwise when its side is the one that asks', () => {
    const game = board();
    const { w, s, p } = game;
    earn(game, 8, 8);
    s.occupier[p('x')] = ME + 1;
    s.occupier[p('y')] = LEAD + 1;
    proposeTerms(w, s, LEAD, FOE, terms({ take: [p('y')] }));
    const wish = terms({ take: [p('x'), p('y')], helped: [{ faction: ME, money: 300 }] });
    const { state } = send(game, s, answer({ terms: wish }));
    expect([state.owner[p('x')], state.owner[p('y')], state.factions[ME]!.money]).toEqual([ME + 1, LEAD + 1, 300]);
    const wrong = send(game, s, answer({ terms: terms({ take: [p('z')] }) }));
    expect([wrong.problem, wrong.state.parleys.length]).toEqual(['notTheirs', 1]);
    // What the enemy has offered cannot be changed any more.
    s.parleys[0]!.isAnswer = true;
    expect(send(game, s, answer({ terms: wish })).state.owner[p('x')]).toBe(FOE + 1);
  });

  test('a demand is shared as the player says, by the rules', () => {
    const game = board();
    const { s, p } = game;
    earn(game, 12, 12);
    game.w.bundle.balance.peace.demandAt = 0.05;
    const wish: Demand = { provinces: [p('y')], men: 0, money: 100, shares: [{ faction: ME, provinces: [p('x')], money: 200 }] };
    s.parleys = [parley('demand', { demand: { provinces: [p('x')], men: 0, money: 0 } })];
    const wrong = send(game, s, answer({ demand: { ...wish, provinces: [p('x')] } }));
    expect([wrong.problem, wrong.state.parleys.length]).toEqual(['notTheirs', 1]);
    // A no does not stop a victory.
    const { state, events } = send(game, s, answer({ accept: false, demand: wish }));
    expect(events[0]).toMatchObject({ type: 'peace', winner: LEAD, provinces: [p('y')], shares: wish.shares });
    expect([state.owner[p('x')], state.owner[p('y')], state.factions[ME]!.money, state.parleys]).toEqual([ME + 1, LEAD + 1, 200, []]);
    // Whom the country it helps makes a vassal, or how many men it wants, is not for the player to say.
    expect(send(game, s, answer({ demand: { ...wish, men: 3000, vassal: true } })).events[0]).toMatchObject({ men: 0 });
  });

  test('the player may ask for men, others may not', () => {
    const game = board({}, true);
    const { s } = game;
    earn(game, 12, 12);
    s.wars[0]!.stakes[1].killedBy[PAL] = 4000;
    game.w.bundle.balance.peace.demandAt = 0.05;
    const problem = (faction: number, men: number) => demandProblem(game.w, s, s.wars[0]!, LEAD, { provinces: [], men: 0, money: 0, shares: [{ faction, provinces: [], money: 0, men }] });
    expect([problem(ME, 2000), problem(ME, 12_001), problem(ME, 0.5), problem(PAL, 2000)]).toEqual([null, 'points', 'men', 'men']);
    const all = { provinces: [], men: 29_000, money: 0 };
    Object.assign(s.wars[0]!.stakes[1], { killed: 0 });
    game.w.rules = { ...game.w.rules, peace: { ...game.w.rules.peace, score: () => ({ progress: 1, points: 99 }) } };
    expect(demandProblem(game.w, s, s.wars[0]!, LEAD, { ...all, shares: [{ faction: ME, provinces: [], money: 0, men: 2000 }] })).toBe('men');
    signPeace(game.w, s, s.wars[0]!, LEAD, { ...all, men: 3000, shares: [{ faction: ME, provinces: [], money: 0, men: 2000 }] });
    expect([ME, LEAD, FOE].map((one) => s.corps.filter(({ faction }) => faction === one).reduce((sum, corps) => sum + menOf(corps), 0))).toEqual([2000, 3000, 25_000]);
  });

  test('a second no in a row: it goes on alone, with its land and points', () => {
    const game = board();
    const { w, s, p } = game;
    earn(game, 4, 4);
    s.occupier[p('x')] = ME + 1;
    proposeCeasefire(w, s, LEAD, FOE);
    const once = send(game, s, answer({ accept: false }));
    expect(once.events).toMatchObject([{ type: 'council', for: [LEAD], against: [ME], passed: false }]);
    const { state } = once;
    state.turn += 3;
    const points = pointsOf(w, state, state.wars[0]!, ME);
    proposeCeasefire(w, state, LEAD, FOE);
    const twice = send(game, state, answer({ accept: false })).state;
    const own = warBetween(twice, ME, FOE);
    expect([own?.sides, twice.wars.length, twice.occupier[p('x')], pointsOf(w, twice, own!, ME)]).toEqual([[ME, FOE], 1, ME + 1, points]);
    expect([truceBetween(twice, LEAD, FOE), truceBetween(twice, ME, FOE)]).toEqual([true, false]);
  });

  test('no answer is a yes', () => {
    const game = board();
    proposeCeasefire(game.w, game.s, LEAD, FOE);
    const { state, events } = runTurn(game.w, game.s);
    expect([state.parleys, state.wars]).toEqual([[], []]);
    expect(events).toContainEqual({ type: 'council', by: LEAD, on: FOE, for: [LEAD, ME], against: [], passed: true });
  });

  test('without an answer the game shares by itself, the player first', () => {
    const game = board();
    const { w, s, p } = game;
    earn(game, 8, 20);
    w.bundle.balance.peace.demandAt = 0.05;
    s.parleys = [parley('demand', { demand: w.rules.ai.claims(w, s, s.wars[0]!, LEAD) })];
    expect(s.parleys[0]!.demand!.shares![0]!.provinces).toContain(p('x'));
    expect(runTurn(w, s).state.owner[p('x')]).toBe(ME + 1);
    // When it cannot be signed as it was, it is worked out anew.
    s.parleys[0]!.demand!.shares![0]!.provinces = [p('home')];
    expect(runTurn(w, s).state.owner[p('x')]).toBe(ME + 1);
  });

  test.each<[string, (game: TestGame) => void]>([
    ['its war', ({ w, s }) => { signPeace(w, s, s.wars[0]!, LEAD, { provinces: [], men: 0, money: 0 }); }],
    ['its country', ({ w, s }) => { eliminate(w, s, LEAD); }],
    ['the help of the player', ({ s }) => { s.wars[0]!.helpers[0] = []; }],
  ])('a parley that has lost %s is dropped', (_, change) => {
    const game = board();
    proposeCeasefire(game.w, game.s, LEAD, FOE);
    change(game);
    expect(send(game, game.s, answer()).problem).toBe('noOffer');
    const { state, events } = runTurn(game.w, game.s);
    expect([state.parleys, events.filter(({ type }) => type === 'council' || type === 'ceasefire')]).toEqual([[], []]);
  });
});

describe('what goes wrong on the way', () => {
  test('an ally that has spent its last ticket cannot ask any more, so the player is not asked either', () => {
    const game = board();
    const { w, s } = game;
    proposeCeasefire(w, s, LEAD, FOE);
    expect(isOpen(s, s.parleys[0]!)).toBe(true);
    s.factions[LEAD]!.tickets = 0;
    expect(isOpen(s, s.parleys[0]!)).toBe(false);
    // To answer the enemy, or to end a war that is won, takes no ticket.
    expect([isOpen(s, parley('white', { isAnswer: true })), isOpen(s, parley('demand'))]).toEqual([true, true]);
  });

  test('peace with an enemy also ends the help against it elsewhere, and that is told', () => {
    const game = board({ alliances: ['me-lead', 'me-pal'] });
    const { w, s } = game;
    declareWar(w, s, PAL, FOE, []);
    s.calls = [];
    s.wars[1]!.helpers = [[{ faction: ME, men: 1000, lost: 0, against: 0 }], []];
    const events = acceptCeasefire(w, s, LEAD, FOE);
    expect(s.wars.map(({ sides, helpers }) => [sides, helpers[0]])).toEqual([[[PAL, FOE], []]]);
    expect(events).toContainEqual({ type: 'leftWar', faction: ME, by: PAL, on: FOE });
  });

  test('land given to a helper is named as its own', () => {
    const game = board();
    const { w, s, p } = game;
    earn(game, 9, 9);
    s.occupier[p('x')] = ME + 1;
    s.occupier[p('y')] = LEAD + 1;
    expect(signTerms(w, s, LEAD, FOE, terms({ take: [p('x'), p('y')] })).find(({ type }) => type === 'settled')).toMatchObject({ take: [p('x'), p('y')], lands: [{ faction: ME, provinces: [p('x')] }] });
  });

  test('whoever fights in the war of an ally cannot court the enemy', () => {
    const { w, s } = board({ tickets: { me: 3 } });
    expect([effortProblem(w, s, ME, FOE, 'improve'), effortProblem(w, s, FOE, ME, 'improve'), effortProblem(w, s, ME, FOE, 'provoke')]).toEqual(['atWar', 'atWar', null]);
  });
});
