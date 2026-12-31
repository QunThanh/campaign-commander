import { describe, expect, test } from 'vitest';
import { applyCommand, type Command } from '../../src/core/commands.ts';
import { changeOpinion } from '../../src/core/relations.ts';
import type { GameState } from '../../src/core/state.ts';
import { advanceTickets, hasTicket, spendTicket, turnsToTicket } from '../../src/core/tickets.ts';
import { proposeCeasefire } from '../../src/core/settlement.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const [ME, ALLY, FRIEND, ENEMY, CHIEF, VASSAL] = [0, 1, 2, 3, 4, 5];
const board = (tickets = 2, more: Partial<Setup> = {}): TestGame => {
  const game = testGame({
    links: 'a-b b-c b-d b-e b-f', factions: { me: 'a b', ally: 'c', friend: 'd', enemy: 'e', chief: 'f', vassal: '' }, chieftains: ['chief'], alliances: ['me-ally'], wars: ['me-enemy'],
    tickets: { me: tickets, ally: 2, chief: 2, vassal: 2 }, ...more,
  });
  game.corps('me', 'a', 60_000);
  for (const other of [ALLY, FRIEND, CHIEF]) changeOpinion(game.w, game.s, ME, other, 60);
  return game;
};
const send = ({ w }: TestGame, s: GameState, command: Command) => applyCommand(w, s, command);
const mine = (s: GameState) => s.factions[ME]?.tickets;

describe('getting tickets', () => {
  test('one every 5 turns, never more than 4', () => {
    const { w, s } = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, tickets: { me: 2, other: 0 } });
    let now = { ...s, turn: 4 };
    const seen: Record<number, number | undefined> = {};
    while (now.turn < 15) { now = runTurn(w, now).state; seen[now.turn] = mine(now); }
    expect([seen[5], seen[9], seen[10], seen[15]]).toEqual([3, 3, 4, 4]);
    expect(now.factions[1]?.tickets).toBe(3);
  });

  test('neither vassals nor chieftains nor the dead get any', () => {
    const { w, s } = testGame({ links: 'a-b b-c c-d', factions: { me: 'a', vassal: 'b', chief: 'c', dead: 'd' }, chieftains: ['chief'], vassals: ['me-vassal'], tickets: { me: 1, vassal: 1, chief: 1, dead: 1 } });
    s.factions[3]!.alive = false;
    s.turn = 5;
    advanceTickets(w, s);
    expect(s.factions.map(({ tickets }) => tickets)).toEqual([2, 1, 1, 1]);
  });

  test('how long the next one takes', () => {
    const { w, s } = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' } });
    expect([1, 2, 4, 5, 9].map((turn) => turnsToTicket(w, { ...s, turn }))).toEqual([4, 3, 1, 5, 1]);
  });

  test('spending never goes below nothing', () => {
    const { s } = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, tickets: { me: 1 } });
    expect(hasTicket(s, ME)).toBe(true);
    spendTicket(s, ME);
    spendTicket(s, ME);
    expect([mine(s), hasTicket(s, ME), hasTicket(s, 42)]).toEqual([0, false, false]);
  });
});

describe('what costs one', () => {
  const costly: [string, Command][] = [
    ['improving', { type: 'effort', on: FRIEND, kind: 'improve' }], ['provoking', { type: 'effort', on: FRIEND, kind: 'provoke' }], ['an alliance', { type: 'offerAlliance', to: FRIEND }],
    ['a vassal', { type: 'askVassal', to: ALLY }], ['annexing', { type: 'annex', of: CHIEF, provinces: [5] }], ['a ceasefire', { type: 'proposeCeasefire', to: ENEMY }],
  ];
  test.each(costly)('%s, whatever the answer is', (_, command) => {
    const game = board();
    for (let seed = 0; seed < 12; seed++) {
      const { state, problem } = send(game, { ...game.s, random: seed * 7919 }, command);
      expect([problem, mine(state)]).toEqual([null, 1]);
    }
  });

  test.each(costly)('without a ticket %s is refused and nothing changes', (_, command) => {
    const game = board(0);
    const { state, problem } = send(game, game.s, command);
    expect(problem).toBe('noTicket');
    expect(state).toBe(game.s);
  });

  test('any other reason is told first', () => {
    const game = board(0);
    changeOpinion(game.w, game.s, ME, FRIEND, -50);
    expect(send(game, game.s, { type: 'offerAlliance', to: FRIEND }).problem).toBe('tooCold');
    changeOpinion(game.w, game.s, ME, FRIEND, 50);
    game.s.allianceAsked[FRIEND] = game.s.turn;
    expect(send(game, game.s, { type: 'offerAlliance', to: FRIEND }).problem).toBe('tooSoon');
  });
});

describe('what is free', () => {
  test('war, answers and giving something up', () => {
    const game = board(0, { vassals: ['me-vassal'], factions: { me: 'a b', ally: 'c', friend: 'd', enemy: 'e', chief: 'f', vassal: '' } });
    const { s } = game;
    s.peaceOffers = [{ from: ENEMY, terms: null }];
    s.efforts = [{ from: ME, to: FRIEND, kind: 'improve', until: 20 }];
    s.annexations = [{ by: ME, of: CHIEF, left: 2, perTurn: 1, prices: {} }];
    const free: Command[] = [
      { type: 'declareWar', on: FRIEND }, { type: 'answerCeasefire', from: ENEMY, accept: true }, { type: 'answerCeasefire', from: ENEMY, accept: false }, { type: 'stopEffort', on: FRIEND },
      { type: 'endAlliance', with: ALLY }, { type: 'releaseVassal', vassal: VASSAL }, { type: 'stopAnnex', of: CHIEF },
    ];
    for (const command of free) {
      const { state, problem } = send(game, { ...s, factions: s.factions.map((one, i) => (i === ME ? { ...one, tickets: 1 } : one)) }, command);
      expect([command.type, problem, mine(state)]).toEqual([command.type, null, 1]);
      expect(send(game, s, command).problem).toBeNull();
    }
  });

  test('a ticket does not come back when the same turn takes the deed back', () => {
    const game = board();
    const begun = send(game, game.s, { type: 'effort', on: FRIEND, kind: 'improve' }).state;
    expect(mine(send(game, begun, { type: 'stopEffort', on: FRIEND }).state)).toBe(1);
  });
});

test('chieftains and vassals need none: they can always ask for peace', () => {
  const cases: [number, Partial<Setup>][] = [
    [CHIEF, { wars: ['me-chief'] }], [VASSAL, { wars: ['me-vassal'], vassals: ['friend-vassal'], factions: { me: 'a b', ally: 'c', friend: 'd', enemy: 'e', chief: '', vassal: 'f' } }],
  ];
  for (const [by, more] of cases) {
    const game = board(2, { ...more, tickets: { chief: 0, vassal: 0 } });
    proposeCeasefire(game.w, game.s, by, ME);
    expect([game.s.peaceOffers, game.s.factions[by]?.tickets]).toEqual([[{ from: by, terms: null }], 0]);
  }
});

test('whoever asks the player for a ceasefire pays for it once, and cannot without a ticket', () => {
  const game = board(2, { tickets: { me: 2, enemy: 1 } });
  proposeCeasefire(game.w, game.s, ENEMY, ME);
  proposeCeasefire(game.w, game.s, ENEMY, ME);
  expect([game.s.peaceOffers, game.s.factions[ENEMY]?.tickets, mine(game.s)]).toEqual([[{ from: ENEMY, terms: null }], 0, 2]);
  game.s.peaceOffers = [];
  expect([proposeCeasefire(game.w, game.s, ENEMY, ME), game.s.peaceOffers]).toEqual([[], []]);
});
