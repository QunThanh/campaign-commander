import { describe, expect, test } from 'vitest';
import { applyCommand, type Command } from '../../src/core/commands.ts';
import { allied, truceBetween } from '../../src/core/diplomacy.ts';
import { eliminate } from '../../src/core/peace.ts';
import { opinionOf } from '../../src/core/relations.ts';
import { endingWith, renewProblem, type PactKind } from '../../src/core/renewal.ts';
import type { GameState } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { swear } from '../../src/core/vassals.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const [ME, NEAR, FAR] = [0, 1, 2];
/** Turn 39; what is agreed between me and near ends with it. */
const board = (kind: PactKind, more: Partial<Setup> = {}, until = 40): TestGame => {
  const game = testGame({ links: 'home-near near-far', factions: { me: 'home', near: 'near', far: 'far' }, tickets: { me: 2, near: 2, far: 2 }, ...more });
  game.s.turn = 39;
  game.s.opinions = { [`${ME}-${NEAR}`]: 70, [`${NEAR}-${FAR}`]: 70 };
  if (kind === 'alliance') game.s.alliances = [{ sides: [ME, NEAR], until, since: 5 }];
  if (kind === 'truce') game.s.truces = [{ sides: [NEAR, ME], until }];
  return game;
};
const answering = (game: TestGame, chance: number): TestGame => {
  game.w.rules = { ...game.w.rules, relations: { ...game.w.rules.relations, renewChance: () => chance } };
  return game;
};
const send = ({ w }: TestGame, s: GameState, command: Command) => applyCommand(w, s, command);
const setOpinion = (game: TestGame, value: number) => { game.s.opinions[`${ME}-${NEAR}`] = value; return game; };

describe('what is about to end', () => {
  test('is known in the last turn, for either side, and earlier on demand', () => {
    const { s } = board('alliance');
    expect([endingWith(s, ME), endingWith(s, NEAR), endingWith(s, FAR)]).toEqual([[{ kind: 'alliance', with: NEAR }], [{ kind: 'alliance', with: ME }], []]);
    s.turn = 38;
    expect([endingWith(s, ME), endingWith(s, ME, 2)]).toEqual([[], [{ kind: 'alliance', with: NEAR }]]);
  });

  test('of several truces with a country only the last counts, and none with friends or enemies', () => {
    const { s } = board('truce');
    expect(endingWith(s, ME)).toEqual([{ kind: 'truce', with: NEAR }]);
    s.truces.push({ sides: [ME, NEAR], until: 60 });
    expect(endingWith(s, ME)).toEqual([]);
    s.turn = 59;
    expect(endingWith(s, ME)).toEqual([{ kind: 'truce', with: NEAR }]);
    const ending = (change: (s: GameState) => void) => { const { s: other } = board('truce'); change(other); return endingWith(other, ME); };
    expect(ending((now) => { now.alliances = [{ sides: [ME, NEAR], until: 60, since: 30 }]; })).toEqual([]);
    expect(ending((now) => { now.factions[NEAR]!.lord = ME; })).toEqual([]);
    expect(ending((now) => { now.wars = [{ sides: [ME, NEAR], since: 30, stakes: [] as never, helpers: [[], []], quiet: [0, 0] }]; })).toEqual([]);
  });
});

describe('the player asks', () => {
  test('an alliance goes on for 35 turns more, as old as it is, and the feelings are as after one that was kept', () => {
    const game = answering(board('alliance'), 1);
    const { state, events, problem } = send(game, game.s, { type: 'renew', with: NEAR });
    expect([problem, events]).toEqual([null, [{ type: 'renewed', by: ME, with: NEAR, kind: 'alliance', accepted: true }]]);
    expect(state.alliances).toEqual([{ sides: [ME, NEAR], until: 75, since: 5 }]);
    expect([opinionOf(game.w, state, ME, NEAR), state.factions[ME]!.tickets, endingWith(state, ME)]).toEqual([80, 1, []]);
    const next = runTurn(game.w, state).state;
    expect([next.turn, allied(next, ME, NEAR)]).toEqual([40, true]);
  });

  test('a peace goes on for as long as a new one', () => {
    const game = answering(board('truce'), 1);
    const { state } = send(game, game.s, { type: 'renew', with: NEAR });
    expect(state.truces).toEqual([{ sides: [NEAR, ME], until: 40 + game.w.bundle.balance.peace.truceTurns }]);
    expect(opinionOf(game.w, state, ME, NEAR)).toBe(70);
    const next = runTurn(game.w, state).state;
    expect([truceBetween(next, ME, NEAR), send(game, next, { type: 'declareWar', on: NEAR }).problem]).toEqual([true, 'truce']);
  });

  test('a refusal costs the ticket, and the pact lasts to its end', () => {
    const game = answering(board('alliance'), 0);
    game.w.bundle.balance.relations.renewAsk = 0;
    const { state, events } = send(game, game.s, { type: 'renew', with: NEAR });
    expect(events).toEqual([{ type: 'renewed', by: ME, with: NEAR, kind: 'alliance', accepted: false }]);
    expect([state.factions[ME]!.tickets, allied(state, ME, NEAR), renewProblem(game.w, state, ME, NEAR)]).toEqual([1, true, 'tooSoon']);
    expect(allied(runTurn(game.w, state).state, ME, NEAR)).toBe(false);
    // Nor is a new alliance to be had at once.
    expect(send(game, { ...state, alliances: [] }, { type: 'offerAlliance', to: NEAR }).problem).toBe('tooSoon');
  });

  test.each([[10, 0.55], [60, 0.8], [-60, 0.2], [100, 0.95], [-100, 0.05]])('peace with a friendliness of %i goes on with a chance of %f', (opinion, chance) => {
    const { w, s } = setOpinion(board('truce'), opinion);
    expect(w.rules.relations.renewChance(w, s, ME, NEAR, 'truce')).toBeCloseTo(chance, 9);
  });

  test('an alliance goes on as likely as it begins', () => {
    const { w, s } = board('alliance');
    expect(w.rules.relations.renewChance(w, s, ME, NEAR, 'alliance')).toBe(w.rules.relations.allianceChance(w, s, ME, NEAR).chance);
  });

  test('why it cannot be asked', () => {
    const problem = (kind: PactKind, change: (game: TestGame) => void = () => {}, other = NEAR) => { const game = board(kind); change(game); return renewProblem(game.w, game.s, ME, other); };
    expect([problem('alliance'), problem('truce')]).toEqual([null, null]);
    expect([problem('alliance', () => {}, ME), problem('truce', () => {}, FAR), problem('alliance', ({ s }) => { s.turn = 38; })]).toEqual(['badTarget', 'notEnding', 'notEnding']);
    expect(problem('truce', ({ s }) => { s.factions[NEAR]!.lord = FAR; })).toBe('isVassal');
    expect([problem('alliance', (game) => { setOpinion(game, 59); }), problem('truce', (game) => { setOpinion(game, 59); })]).toEqual(['tooCold', null]);
    expect(problem('truce', ({ s }) => { s.refusals = [{ sides: [ME, NEAR], until: 41, isRenewal: true }]; })).toBe('tooSoon');
    // They have only refused something else, such as to become a vassal.
    expect(problem('alliance', ({ s }) => { s.refusals = [{ sides: [ME, NEAR], until: 41 }]; })).toBeNull();
    expect(problem('truce', ({ s }) => { s.factions[ME]!.tickets = 0; })).toBe('noTicket');
  });
});

test('an ally that would not become a vassal can still be asked to go on, once', () => {
  const game = answering(board('alliance'), 0);
  game.w.rules = { ...game.w.rules, relations: { ...game.w.rules.relations, vassalChance: () => 0 } };
  game.s.turn = 36;
  game.corps('me', 'home', 60_000);
  let { state } = send(game, game.s, { type: 'askVassal', to: NEAR });
  expect(state.refusals).toHaveLength(1);
  state = { ...state, turn: 39 };
  const asked = send(game, state, { type: 'renew', with: NEAR });
  expect([asked.problem, send(game, asked.state, { type: 'renew', with: NEAR }).problem]).toEqual([null, 'tooSoon']);
});

test('a yes to those who have asked is always possible, even when feelings have cooled a little since', () => {
  const game = setOpinion(answering(board('alliance'), 0), 59);
  game.s.renewals = [{ by: NEAR, kind: 'alliance' }];
  expect(send(game, game.s, { type: 'renew', with: NEAR }).state.alliances[0]?.until).toBe(75);
});

describe('the computer asks', () => {
  const always = (game: TestGame): TestGame => {
    game.w.bundle.balance.relations.renewAsk = 1;
    return game;
  };
  const thinking = { thinking: true, people: {}, money: { me: 0, near: 0, far: 0 } };

  test('the player a turn ahead: it pays the ticket, and a yes is certain and free', () => {
    const game = answering(always(board('alliance', thinking)), 0);
    game.s.turn = 38;
    const { state } = runTurn(game.w, game.s);
    expect([state.turn, state.renewals, state.factions[NEAR]!.tickets]).toEqual([39, [{ by: NEAR, kind: 'alliance' }], 1]);
    state.factions[ME]!.tickets = 0;
    const { state: agreed, events, problem } = send(game, state, { type: 'renew', with: NEAR });
    expect([problem, events, agreed.factions[ME]!.tickets, agreed.alliances[0]?.until, agreed.renewals]).toEqual([null, [{ type: 'renewed', by: NEAR, with: ME, kind: 'alliance', accepted: true }], 0, 75, []]);
    // To say nothing lets it end.
    const silent = runTurn(game.w, state).state;
    expect([silent.renewals, allied(silent, ME, NEAR)]).toEqual([[], false]);
  });

  test('for peace only a stronger country that it does not hate, and nobody without a ticket', () => {
    const asked = (change: (game: TestGame) => void) => {
      const game = always(board('truce', thinking));
      game.s.turn = 38;
      change(game);
      game.w.rules.ai.diplomacy(game.w, game.s);
      return game.s.renewals.length;
    };
    const armed = (game: TestGame) => { game.corps('me', 'home', 5000); };
    expect(asked(armed)).toBe(1);
    expect(asked(() => {})).toBe(0);
    expect(asked((game) => { armed(game); setOpinion(game, -60); })).toBe(0);
    expect(asked((game) => { armed(game); game.s.factions[NEAR]!.tickets = 0; })).toBe(0);
  });

  test('two of them agree in the last turn, at the price of a ticket', () => {
    const played = (tickets: number) => {
      const game = answering(always(board('alliance', { ...thinking, tickets: { me: 0, near: tickets, far: tickets } })), 1);
      game.s.alliances = [{ sides: [NEAR, FAR], until: 40, since: 5 }];
      const events = game.w.rules.ai.diplomacy(game.w, game.s).filter(({ type }) => type === 'renewed');
      return [events, game.s.alliances[0]?.until, game.s.factions[NEAR]!.tickets + game.s.factions[FAR]!.tickets];
    };
    expect(played(2)).toEqual([[{ type: 'renewed', by: NEAR, with: FAR, kind: 'alliance', accepted: true }], 75, 3]);
    expect(played(0)).toEqual([[], 40, 0]);
  });
});

test('whoever has asked and is gone, or obeys somebody now, is forgotten', () => {
  const asked = () => { const game = board('truce'); game.s.renewals = [{ by: NEAR, kind: 'truce' }]; return game; };
  const [gone, sworn] = [asked(), asked()];
  eliminate(gone.w, gone.s, NEAR);
  swear(sworn.w, sworn.s, FAR, NEAR, false);
  expect([gone.s.renewals, sworn.s.renewals]).toEqual([[], []]);
  // The peace has been replaced by a longer one: what was offered is no longer about anything.
  const { w, s } = asked();
  s.truces.push({ sides: [ME, NEAR], until: 70 });
  expect(renewProblem(w, s, ME, NEAR)).toBe('notEnding');
});
