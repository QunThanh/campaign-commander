import { beforeEach, describe, expect, test } from 'vitest';
import { applyCommand, type Command } from '../../src/core/commands.ts';
import { holdCouncil, mayVote, seatsOf } from '../../src/core/council.ts';
import { allied, truceBetween, warBetween } from '../../src/core/diplomacy.ts';
import { declareWar } from '../../src/core/peace.ts';
import { changeOpinion, opinionOf } from '../../src/core/relations.ts';
import { proposeCeasefire, proposeTerms } from '../../src/core/settlement.ts';
import { pointsOf } from '../../src/core/spoils.ts';
import type { GameState, Terms, TurnEvent } from '../../src/core/state.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const [ME, FOE, PAL, TWO, THEIR] = [0, 1, 2, 3, 4];
/** `me` has two allies and `foe` one; who of them helps is given by `helpers`. */
const board = (helpers: string[], more: Partial<Setup> = {}): TestGame => {
  const game = testGame({
    links: 'home-x x-y y-z z-seat pal-y two-z seat-their home-pal', factions: { me: 'home', foe: 'seat x y z', pal: 'pal', two: 'two', their: 'their' },
    alliances: ['me-pal', 'me-two', 'foe-their'], tickets: { me: 3, foe: 3 }, ...more,
  });
  const { w, s, f } = game;
  game.corps('foe', 'seat', 30_000);
  declareWar(w, s, ME, FOE, []);
  s.calls = [];
  s.wars[0]!.helpers = [[], []];
  for (const name of helpers) s.wars[0]!.helpers[name === 'their' ? 1 : 0].push({ faction: f(name), men: 1000, lost: 0, against: 0 });
  return game;
};
/** What every helper says, by faction; those left out say yes. The enemy agrees or not. */
const answers = (game: TestGame, says: Record<number, boolean>, enemy = true): void => {
  const { rules } = game.w;
  game.w.rules = {
    ...rules, relations: { ...rules.relations, peaceVote: (_w, _s, _war, helper) => ({ chance: Number(says[helper] ?? true), reasons: [] }) },
    peace: { ...rules.peace, ceasefireChance: () => Number(enemy), termsChance: () => Number(enemy) },
  };
};
const strong = (game: TestGame, ...strengths: number[]): void => { game.w.rules = { ...game.w.rules, peace: { ...game.w.rules.peace, strengths: () => strengths } }; };
const send = ({ w }: TestGame, s: GameState, command: Command) => applyCommand(w, s, command);
const ask = (game: TestGame, s: GameState = game.s) => send(game, s, { type: 'proposeCeasefire', to: FOE });
const kinds = (events: readonly TurnEvent[]) => events.map(({ type }) => type);
const terms = (more: Partial<Terms> = {}): Terms => ({ take: [], give: [], money: 0, ...more });

describe('the weight of a vote', () => {
  const weights = (helpers: string[], ...strengths: number[]) => {
    const game = board(helpers);
    strong(game, ...strengths);
    return seatsOf(game.w, game.s, game.s.wars[0]!, ME, null).map(({ weight }) => Number(weight.toFixed(3)));
  };

  test('goes by strength, but nobody has more than half', () => {
    expect(weights(['pal', 'two'], 42, 0, 15, 8, 0)).toEqual([0.5, 0.326, 0.174]);
    expect(weights(['pal'], 42, 0, 15, 8, 0)).toEqual([0.5, 0.5]);
    expect(weights(['pal', 'two'], 30, 0, 30, 40, 0)).toEqual([0.3, 0.3, 0.4]);
    expect(weights(['pal', 'two'], 10, 0, 80, 10, 0)).toEqual([0.25, 0.5, 0.25]);
    expect(weights([], 42, 0, 15, 8, 0)).toEqual([1]);
    expect(weights(['pal', 'two'], 0, 0, 0, 0, 0).reduce((sum, one) => sum + one, 0)).toBeCloseTo(1, 2);
  });

  test('a vassal gives its strength to its lord', () => {
    const game = board(['pal', 'two'], { vassals: ['pal-their'], alliances: ['me-pal', 'me-two'] });
    strong(game, 30, 0, 10, 40, 20);
    expect(seatsOf(game.w, game.s, game.s.wars[0]!, ME, null).map(({ weight }) => weight)).toEqual([0.3, 0.3, 0.4]);
  });
});

describe('a vote on peace', () => {
  test('exactly half is not enough, whatever the rounding does to the strengths', () => {
    // The helpers are the stronger ones here, so that it is one of them that is held at half.
    const strengths = Array.from({ length: 60 }, (_, i) => [1 + i * 0.37, 90 + i * 1.13, 2 + i * 0.71] as const);
    for (const [mine, pals, twos] of strengths) {
      const game = board(['pal', 'two']);
      answers(game, { [PAL]: false });
      strong(game, mine, 0, pals, twos, 0);
      expect(holdCouncil(game.w, game.s, game.s.wars[0]!, ME, null).passed).toBe(false);
      const alone = board(['pal']);
      answers(alone, { [PAL]: false });
      strong(alone, mine, 0, pals, 0, 0);
      expect(holdCouncil(alone.w, alone.s, alone.s.wars[0]!, ME, null).passed).toBe(false);
    }
  });

  test('one ally against stops it, the second time it leaves and the peace is made', () => {
    const game = board(['pal']);
    answers(game, { [PAL]: false });
    const first = ask(game);
    expect(first.events).toEqual([{ type: 'council', by: ME, on: FOE, for: [ME], against: [PAL], passed: false }]);
    // No ticket is spent before the side agrees.
    expect([first.state.factions[ME]!.tickets, first.state.wars.length, first.state.wars[0]!.helpers[0][0]!.against, first.state.wars[0]!.quiet]).toEqual([3, 1, 1, [4, 0]]);
    expect([ask(game, first.state).problem, send(game, first.state, { type: 'negotiate', to: FOE, terms: terms() }).problem]).toEqual(['councilWait', 'councilWait']);
    first.state.turn += 3;
    const second = ask(game, first.state);
    expect(kinds(second.events)).toEqual(['council', 'splitOff', 'ceasefire']);
    expect(second.events[0]).toMatchObject({ against: [PAL], passed: true });
    expect(second.events[1]).toEqual({ type: 'splitOff', faction: PAL, from: ME, on: FOE });
    expect(second.state.factions[ME]!.tickets).toBe(2);
  });

  test('of two allies one yes is enough', () => {
    const game = board(['pal', 'two']);
    answers(game, { [PAL]: false });
    const { state, events } = ask(game);
    expect(kinds(events)).toEqual(['council', 'ceasefire']);
    expect([state.wars, truceBetween(state, PAL, FOE)]).toEqual([[], true]);
    answers(game, { [PAL]: false, [TWO]: false });
    expect(kinds(ask(game).events)).toEqual(['council']);
  });

  test('a yes in between starts the count anew', () => {
    const game = board(['pal']);
    const { w, s } = game;
    const war = s.wars[0]!;
    const counts = [false, true, false, false].map((says) => {
      answers(game, { [PAL]: says });
      const { passed, leaving } = holdCouncil(w, s, war, ME, null);
      return [war.helpers[0][0]!.against, passed, leaving];
    });
    // `w` was read before the answers were put in: the rules are looked up anew each time.
    expect(counts).toEqual([[1, false, []], [0, true, []], [1, false, []], [2, true, [PAL]]]);
  });

  test('whoever leaves goes on alone, with its land and its points', () => {
    const game = board(['pal', 'their']);
    const { s, p } = game;
    s.occupier[p('y')] = PAL + 1;
    s.occupier[p('x')] = ME + 1;
    Object.assign(s.wars[0]!.stakes[1], { killed: 5000, killedBy: { [PAL]: 3000 } });
    s.wars[0]!.helpers[0][0]!.against = 1;
    const points = pointsOf(game.w, s, s.wars[0]!, PAL);
    const feelings = [opinionOf(game.w, s, ME, PAL)];
    answers(game, { [PAL]: false });
    const { state } = ask(game);
    const own = warBetween(state, PAL, FOE);
    expect([own?.sides, own?.since, own?.helpers, state.wars.length]).toEqual([[PAL, FOE], s.wars[0]!.since, [[], []], 1]);
    expect([state.occupier[p('y')], state.occupier[p('x')], pointsOf(game.w, state, own!, PAL)]).toEqual([PAL + 1, 0, points]);
    expect([truceBetween(state, ME, FOE), truceBetween(state, PAL, FOE), truceBetween(state, ME, THEIR), truceBetween(state, PAL, THEIR), allied(state, ME, PAL)]).toEqual([true, false, true, false, true]);
    expect([opinionOf(game.w, state, ME, PAL)]).toEqual(feelings);
    // Nothing is paid for land that goes on being fought over.
    expect(state.factions[PAL]!.money).toBe(s.factions[PAL]!.money);
  });

  test('when the enemy says no nobody leaves, but the count stands', () => {
    const game = board(['pal']);
    game.s.wars[0]!.helpers[0][0]!.against = 1;
    answers(game, { [PAL]: false }, false);
    const { state, events } = ask(game);
    expect(kinds(events)).toEqual(['council', 'ceasefireOffered']);
    expect([state.wars.length, state.wars[0]!.helpers[0]]).toEqual([1, [{ faction: PAL, men: 1000, lost: 0, against: 2 }]]);
  });

  test('land of whoever leaves is no part of the terms any more', () => {
    const game = board(['pal']);
    const { s, p } = game;
    s.occupier[p('y')] = PAL + 1;
    s.occupier[p('x')] = ME + 1;
    s.wars[0]!.helpers[0][0]!.against = 1;
    answers(game, { [PAL]: false });
    const { state, events, problem } = send(game, s, { type: 'negotiate', to: FOE, terms: terms({ take: [p('x'), p('y')], helped: [{ faction: PAL, money: 0 }] }) });
    expect(problem).toBeNull();
    expect(events.at(-1)).toEqual({ type: 'settled', by: ME, with: FOE, take: [p('x')], give: [], money: 0 });
    expect([state.owner[p('x')], state.owner[p('y')], state.occupier[p('y')]]).toEqual([ME + 1, FOE + 1, PAL + 1]);
  });

  test('nobody votes without helpers', () => {
    const game = board([]);
    answers(game, {});
    const { random } = game.s;
    const { passed, events } = holdCouncil(game.w, game.s, game.s.wars[0]!, ME, null);
    expect([passed, events, game.s.random === random, mayVote(game.s, game.s.wars[0]!, ME)]).toEqual([true, [], true, true]);
    expect(kinds(ask(game).events)).toEqual(['ceasefire']);
  });
});

describe('the side that is asked', () => {
  test('votes when its main country has agreed; a no of its helpers is a refusal', () => {
    const game = board(['their']);
    answers(game, { [THEIR]: false });
    const { state, events } = ask(game);
    expect(kinds(events)).toEqual(['council', 'ceasefireOffered']);
    expect([events[1], state.wars[0]!.quiet, state.factions[ME]!.tickets]).toEqual([{ type: 'ceasefireOffered', by: ME, to: FOE, refused: true, terms: null }, [0, 4], 2]);
    // Until they may vote again every offer is turned down.
    answers(game, {});
    state.refusals = [];
    expect(kinds(ask(game, state).events)).toEqual(['ceasefireOffered']);
    state.turn += 3;
    expect(kinds(ask(game, state).events)).toEqual(['council', 'ceasefire']);
  });

  test('so does the player who accepts an offer', () => {
    const game = board(['pal']);
    const { w, s } = game;
    proposeCeasefire(w, s, FOE, ME);
    expect(s.peaceOffers).toHaveLength(1);
    answers(game, { [PAL]: false });
    const accept: Command = { type: 'answerCeasefire', from: FOE, accept: true };
    const { state, events } = send(game, s, accept);
    expect(kinds(events)).toEqual(['council', 'ceasefireOffered']);
    expect([state.peaceOffers, state.wars.length, state.refusals.length]).toEqual([[], 1, 1]);
    s.wars[0]!.quiet = [9, 0];
    expect(send(game, s, accept).problem).toBe('councilWait');
    s.wars[0]!.quiet = [0, 0];
    answers(game, {});
    expect(kinds(send(game, s, accept).events)).toEqual(['council', 'ceasefire']);
  });

  test('its helpers look at what they get themselves', () => {
    const game = board(['their', 'pal']);
    const { w, s, p } = game;
    s.occupier[p('home')] = THEIR + 1;
    s.wars[0]!.stakes[0].killed = 0;
    const seen: number[][] = [];
    game.w.rules = { ...w.rules, peace: { ...w.rules.peace, termsChance: () => 1 }, relations: { ...w.rules.relations, peaceVote: (_w, _s, _war, helper, gets, points) => { seen.push([helper, gets, points]); return { chance: 1, reasons: [] }; } } };
    s.occupier[p('y')] = PAL + 1;
    const value = w.rules.peace.landPrice(w, s.wars[0]!, FOE, p('y'));
    proposeTerms(game.w, s, ME, FOE, terms({ take: [p('y')] }));
    expect(seen.map(([helper, gets]) => [helper, gets])).toEqual([[PAL, value], [THEIR, 0]]);
    expect([seen[0]![2], seen[1]![2]! > 0]).toEqual([value, true]);
  });
});

describe('how likely a helper is for peace', () => {
  let game: TestGame;
  beforeEach(() => { game = board(['pal']); });
  const chance = (gets: number, points: number) => {
    const { chance: found, reasons } = game.w.rules.relations.peaceVote(game.w, game.s, game.s.wars[0]!, PAL, gets, points);
    return [Number(found.toFixed(6)), reasons.map(({ reason }) => reason)];
  };

  test('is made of these parts', () => {
    expect([chance(0, 0), chance(5, 10), chance(4.9, 10), chance(0, 10)]).toEqual([[0.6, ['base']], [0.85, ['base', 'goodShare']], [0.6, ['base']], [0.3, ['base', 'nothing']]]);
    game.s.wars[0]!.helpers[0][0]!.lost = 300;
    expect(chance(0, 0)).toEqual([0.75, ['base', 'bled']]);
    game.s.occupier[game.p('home')] = FOE + 1;
    expect(chance(0, 0)).toEqual([0.95, ['base', 'losing', 'bled']]);
  });

  test('hatred counts only when it was there before the war', () => {
    const { w, s } = game;
    const { hatred } = w.bundle.balance.relations;
    const set = (value: number) => changeOpinion(w, s, PAL, FOE, value - opinionOf(w, s, PAL, FOE));
    set(hatred - 19);
    expect(chance(0, 0)).toEqual([0.6, ['base']]);
    set(hatred - 20);
    expect(chance(0, 0)).toEqual([0.4, ['base', 'hatesThem']]);
  });
});
