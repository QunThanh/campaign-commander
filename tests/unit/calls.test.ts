import { describe, expect, test } from 'vitest';
import { answerCall, callAllies, callProblem, waitOfCall } from '../../src/core/calls.ts';
import { applyCommand, type Command } from '../../src/core/commands.ts';
import { hostile, recentlyRefused } from '../../src/core/diplomacy.ts';
import { canDeclareWar, declareWar, eliminate, signPeace } from '../../src/core/peace.ts';
import { changeOpinion, opinionOf } from '../../src/core/relations.ts';
import type { GameState } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const [ME, PAL, FOE, THEIR, FAR] = [0, 1, 2, 3, 4];
const board = (more: Partial<Setup> = {}): TestGame => testGame({
  links: 'home-a a-pal pal-foe foe-their their-far', factions: { me: 'home a', pal: 'pal', foe: 'foe', their: 'their', far: 'far' }, wars: ['me-foe'], alliances: ['me-pal', 'foe-their'], ...more,
});
const set = ({ w, s }: TestGame, a: number, b: number, value: number) => changeOpinion(w, s, a, b, value - opinionOf(w, s, a, b));
/** Everybody says yes, or no. */
const answering = (game: TestGame, isYes: boolean): TestGame => {
  game.w.rules = { ...game.w.rules, relations: { ...game.w.rules.relations, joinChance: () => ({ chance: Number(isYes), reasons: [] }) } };
  return game;
};
const send = ({ w }: TestGame, s: GameState, command: Command) => applyCommand(w, s, command);
const helpers = (s: GameState, war = 0) => s.wars[war]?.helpers.map((list) => list.map(({ faction }) => faction));

describe('the chance that an ally joins', () => {
  /** Nobody is outmatched, and the war is a just one. */
  const chance = (change: (game: TestGame) => void = () => {}, isAttacked = false) => {
    const game = board();
    game.corps('me', 'home', 20_000);
    set(game, ME, PAL, 70);
    change(game);
    const { chance: found, reasons } = game.w.rules.relations.joinChance(game.w, game.s, ME, PAL, FOE, isAttacked);
    return [Number(found.toFixed(6)), reasons.map(({ reason }) => reason)];
  };

  test('is made of these parts', () => {
    expect(chance()).toEqual([0.6, ['ally']]);
    expect(chance(() => {}, true)).toEqual([0.8, ['ally', 'attacked']]);
    expect(chance((game) => set(game, PAL, FOE, -60))).toEqual([0.8, ['ally', 'hatesThem']]);
    expect(chance((game) => set(game, PAL, FOE, 30))).toEqual([0.2, ['ally', 'friendOfThem']]);
    expect(chance(({ s }) => { s.wars[0]!.isUnjust = true; })).toEqual([0.45, ['ally', 'unjust']]);
    // Whoever is attacked is not to blame.
    expect(chance(({ s }) => { s.wars[0]!.isUnjust = true; }, true)).toEqual([0.8, ['ally', 'attacked']]);
    expect(chance((game) => { game.s.wars.push({ ...structuredClone(game.s.wars[0]!), sides: [FAR, PAL] }); })).toEqual([0.4, ['ally', 'busy']]);
    expect(chance(({ corps }) => { corps('their', 'their', 90_000); })).toEqual([0.6, ['ally']]);
    expect(chance(({ corps }) => { corps('foe', 'foe', 90_000); })).toEqual([0.4, ['ally', 'outmatched']]);
  });

  test('is never below 5% nor above 95%', () => {
    expect(chance((game) => { set(game, PAL, FOE, 30); game.corps('foe', 'foe', 90_000); })[0]).toBe(0.05);
    expect(chance((game) => { set(game, PAL, FOE, -60); set(game, ME, PAL, 100); }, true)[0]).toBe(0.95);
  });

  test('before the war it is what it will be then', () => {
    const game = board({ wars: [] });
    set(game, ME, PAL, 70);
    game.corps('me', 'home', 20_000);
    const seen = game.w.rules.relations.joinChance(game.w, game.s, ME, PAL, FOE, false);
    expect([Number(seen.chance.toFixed(6)), seen.reasons.map(({ reason }) => reason)]).toEqual([0.45, ['ally', 'unjust']]);
    // Borders are touched by the war: an unjust one costs 10 with every neighbour, which must not count.
    let yes = 0;
    for (let seed = 0; seed < 400; seed++) {
      const { state } = send(game, { ...structuredClone(game.s), random: seed * 7919 }, { type: 'declareWar', on: FOE, call: [PAL] });
      yes += Number(helpers(state)?.[0]?.includes(PAL));
    }
    expect(Math.abs(yes / 400 - 0.45)).toBeLessThan(0.07);
  });
});

describe('an answer', () => {
  test('whoever says yes is a helper, 20 points worse with the enemy', () => {
    const game = answering(board(), true);
    const { w, s, corps } = game;
    corps('pal', 'pal', 4000);
    expect(callAllies(w, s, ME, FOE, [PAL])).toEqual([{ type: 'joinedWar', faction: PAL, by: ME, on: FOE }]);
    expect(s.wars[0]!.helpers).toEqual([[{ faction: PAL, men: 4000, lost: 0, against: 0 }], []]);
    expect([hostile(s, PAL, FOE), hostile(s, PAL, THEIR), opinionOf(w, s, PAL, FOE), opinionOf(w, s, ME, PAL), opinionOf(w, s, PAL, THEIR)]).toEqual([true, false, -10, 10, 10]);
  });

  test('whoever says no costs 15 friendliness and waits 5 turns, but may be asked other things', () => {
    const game = answering(board(), false);
    const { w, s } = game;
    expect(callAllies(w, s, ME, FOE, [PAL])).toEqual([{ type: 'callRefused', faction: PAL, by: ME, on: FOE }]);
    expect([opinionOf(w, s, ME, PAL), waitOfCall(s, ME, PAL), callProblem(w, s, ME, PAL, FOE), recentlyRefused(s, ME, PAL)]).toEqual([-5, 5, 'tooSoon', false]);
    s.turn += 4;
    expect([waitOfCall(s, ME, PAL), callProblem(w, s, ME, PAL, FOE)]).toEqual([1, 'tooSoon']);
    s.turn += 1;
    expect([waitOfCall(s, ME, PAL), callProblem(w, s, ME, PAL, FOE)]).toEqual([0, null]);
  });
});

test('who cannot be called', () => {
  const problem = (more: Partial<Setup>, change: (game: TestGame) => void = () => {}, isPlanned = false) => {
    const game = board(more);
    change(game);
    return callProblem(game.w, game.s, ME, PAL, FOE, isPlanned);
  };
  expect(problem({})).toBeNull();
  expect([problem({ wars: [] }), problem({ wars: [] }, () => {}, true)]).toEqual(['notAtWar', null]);
  expect(problem({ alliances: [] })).toBe('notAllied');
  expect(problem({ helpers: ['me-foe:pal'] })).toBe('alreadyIn');
  expect(problem({ wars: ['me-foe', 'pal-foe'] })).toBe('alreadyIn');
  expect(problem({ alliances: ['me-pal', 'pal-foe'] })).toBe('alliedWithThem');
  expect(problem({}, ({ s }) => { s.truces.push({ sides: [PAL, FOE], until: 9 }); })).toBe('truce');
  expect(problem({}, ({ s }) => { s.refusals.push({ sides: [ME, PAL], until: 9, isCall: true }); })).toBe('tooSoon');
  // The war of a vassal is one of its lord, who calls for it.
  expect(problem({ wars: ['far-foe'], vassals: ['me-far'] })).toBeNull();
});

describe('a new war', () => {
  test('the player calls whom it has chosen and nobody else; who cannot be called is left out', () => {
    const game = answering(board({ wars: [], alliances: ['me-pal', 'foe-far'] }), true);
    expect(helpers(send(game, game.s, { type: 'declareWar', on: FOE }).state)).toEqual([[], [FAR]]);
    const both = answering(board({ wars: [], alliances: ['me-pal', 'me-far'] }), true);
    both.s.truces.push({ sides: [FAR, FOE], until: 9 });
    const { state, events, problem } = send(both, both.s, { type: 'declareWar', on: FOE, call: [FAR, PAL, PAL] });
    expect([problem, helpers(state), events.map(({ type }) => type)]).toEqual([null, [[PAL], []], ['warDeclared', 'joinedWar']]);
  });

  test('the computer calls its allies at once, whether it attacks or is attacked', () => {
    const attacked = answering(board({ wars: [] }), true);
    expect(helpers(send(attacked, attacked.s, { type: 'declareWar', on: FOE }).state)).toEqual([[], [THEIR]]);
    const { w, s } = answering(board({ wars: [] }), true);
    expect(declareWar(w, s, FOE, ME).map(({ type }) => type)).toEqual(['warDeclared', 'joinedWar']);
    // The player has been attacked, and has to call by itself.
    expect(helpers(s)).toEqual([[THEIR], []]);
  });

  test('later more allies can be called', () => {
    const game = answering(board(), true);
    expect(helpers(send(game, game.s, { type: 'callAllies', on: FOE, allies: [PAL] }).state)).toEqual([[PAL], []]);
    expect(send(game, game.s, { type: 'callAllies', on: FAR, allies: [PAL] }).problem).toBe('notAtWar');
    expect(send(game, game.s, { type: 'callAllies', on: FOE, allies: [THEIR] }).problem).toBe('notAllied');
  });

  test('whoever helps against a country cannot declare war on it as well', () => {
    const game = board({ wars: ['pal-foe'], helpers: ['pal-foe:me'] });
    expect([send(game, game.s, { type: 'declareWar', on: FOE }).problem, canDeclareWar(game.s, FOE, ME)]).toEqual(['helping', true]);
  });

  test('without a reason it is remembered as such', () => {
    const { w, s } = board({ wars: [] });
    declareWar(w, s, ME, FOE);
    set({ w, s } as TestGame, ME, FAR, -80);
    declareWar(w, s, ME, FAR);
    expect(s.wars.map(({ isUnjust }) => isUnjust)).toEqual([true, undefined]);
  });
});

describe('the player who is called', () => {
  const called = () => {
    const game = board({ wars: [] });
    declareWar(game.w, game.s, PAL, FOE);
    game.s.wars[0]!.helpers = [[], []];
    return game;
  };

  test('finds it in `calls`, and nothing has been said yet', () => {
    const { w, s } = board({ wars: [] });
    const before = opinionOf(w, s, ME, PAL);
    expect(declareWar(w, s, PAL, FOE)).toContainEqual({ type: 'called', by: PAL, to: ME, on: FOE });
    expect([s.calls, opinionOf(w, s, ME, PAL) - before, hostile(s, ME, FOE)]).toEqual([[{ from: PAL, on: FOE }], expect.any(Number), false]);
    expect(callAllies(w, s, PAL, FOE, [ME])).toEqual([]);
  });

  test('says yes', () => {
    const game = called();
    const { state, events } = send(game, game.s, { type: 'answerCall', from: PAL, on: FOE, accept: true });
    expect([events, helpers(state), state.calls]).toEqual([[{ type: 'joinedWar', faction: ME, by: PAL, on: FOE }], [[ME], []], []]);
  });

  test('to say no and to say nothing are the same', () => {
    const game = called();
    const before = opinionOf(game.w, game.s, ME, PAL);
    const said = send(game, game.s, { type: 'answerCall', from: PAL, on: FOE, accept: false }).state;
    const silent = runTurn(game.w, game.s).state;
    for (const state of [said, silent]) expect([state.calls, opinionOf(game.w, state, ME, PAL) - before, state.refusals]).toEqual([[], -15, [{ sides: [PAL, ME], until: 6, isCall: true }]]);
    expect(send(game, said, { type: 'answerCall', from: PAL, on: FOE, accept: true }).problem).toBe('noOffer');
  });

  test.each<[string, (game: TestGame) => void]>([
    ['the war is over', ({ w, s }) => { signPeace(w, s, s.wars[0]!, PAL, { provinces: [], men: 0, money: 0 }); }],
    ['the caller is gone', ({ w, s }) => { eliminate(w, s, PAL); }],
    ['the enemy is gone', ({ w, s }) => { eliminate(w, s, FOE); }],
    ['they are no allies any more', ({ s }) => { s.alliances = []; }],
  ])('a call is forgotten without a price when %s', (_, change) => {
    const game = called();
    change(game);
    const before = opinionOf(game.w, game.s, ME, PAL);
    expect(answerCall(game.w, structuredClone(game.s), PAL, FOE, false)).toEqual([]);
    const { state } = runTurn(game.w, game.s);
    expect([state.calls, state.refusals.length, opinionOf(game.w, state, ME, PAL)]).toEqual([[], 0, before]);
  });

  test('is called as well when provinces break away from an ally', () => {
    const game = testGame({ links: 'me-cap cap-b', factions: { me: 'me', pal: 'cap b' }, alliances: ['me-pal'] });
    game.s.factions[PAL]!.taxLevel = 'extreme';
    game.s.stability[game.p('b')] = 1;
    const { state, events } = runTurn(game.w, game.s);
    expect(state.calls).toEqual([{ from: PAL, on: 2 }]);
    expect(events).toContainEqual({ type: 'called', by: PAL, to: ME, on: 2 });
  });
});

describe('an ally that has not been called stands aside', () => {
  const pals = (more: Partial<Setup> = {}) => {
    const game = testGame({
      links: 'home-foe foe-back back-seat', factions: { me: 'home', foe: 'foe back', pal: 'seat' }, wars: ['me-foe'], alliances: ['foe-pal'], ...more,
    });
    const guest = game.corps('pal', 'foe', 5000);
    return { ...game, guest };
  };
  const attack = (game: ReturnType<typeof pals>, men: number) => {
    game.corps('me', 'home', men, { order: { type: 'attack', to: game.p('foe') } });
    return runTurn(game.w, game.s);
  };
  const guestOf = (s: GameState, { guest }: ReturnType<typeof pals>) => s.corps.find(({ id }) => id === guest.id);

  test('when the province it stands in is attacked', () => {
    const game = pals();
    const { state, events } = attack(game, 3000);
    const [assault] = events.filter((event) => event.type === 'assault');
    expect(assault).toMatchObject({ won: true, factions: [0, 1] });
    // The new holder is no friend of it, so it goes home, without having lost a man.
    expect(guestOf(state, game)).toMatchObject({ at: game.p('seat'), units: [{ men: 5000 }] });
  });

  test('but it holds the province together with its ally once it helps', () => {
    const game = pals({ helpers: ['foe-me:pal'] });
    const { state, events } = attack(game, 3000);
    expect(events.filter((event) => event.type === 'assault')).toMatchObject([{ won: false, factions: [0, 1, 2] }]);
    expect(guestOf(state, game)?.units[0]?.men).toBeLessThan(5000);
  });

  test('when two armies meet beside it', () => {
    const game = pals();
    game.corps('foe', 'foe', 1000);
    // It passes through and has no quarrel with the guest.
    game.corps('me', 'foe', 3000);
    const { state, events } = runTurn(game.w, game.s);
    expect(events.filter((event) => event.type === 'clash')).toMatchObject([{ winner: 0, loser: 1, factions: [0, 1] }]);
    expect(guestOf(state, game)?.units[0]?.men).toBe(5000);
  });

  test('and under the stones of a siege', () => {
    const game = pals({ buildings: { foe: ['wall'] } });
    game.corps('me', 'home', 3000, { engines: 6, order: { type: 'bombard', to: game.p('foe') } });
    const { state, events } = runTurn(game.w, game.s);
    expect(events.filter((event) => event.type === 'bombarded')).toMatchObject([{ men: 0 }]);
    expect(guestOf(state, game)?.units[0]?.men).toBe(5000);
  });

  test('the odds shown before an attack leave it out', () => {
    const [aside, helping] = [pals(), pals({ helpers: ['foe-me:pal'] })].map(({ w, s, p }) => w.rules.combat.defencePower(w, s, p('foe'), [ME])) as [number, number];
    expect(helping - aside).toBeGreaterThan(5000);
  });
});
