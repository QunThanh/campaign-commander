import { expect, test } from 'vitest';
import { againstHistory, framesOf, paceOf, tally, type Frame } from '../../src/core/chronicle.ts';
import { changeHands, handOver } from '../../src/core/state.ts';
import { testGame } from '../helpers/world.ts';

/** Ten days a turn from the start of 966, so turns 1 to 3 are January. */
const board = () => {
  const game = testGame({ links: 'a-b b-c c-d d-e', factions: { me: 'a', other: 'b c d', third: 'e' } });
  game.w.bundle.campaign.calendar = { year: 966, month: 1, day: 1, daysPerTurn: 10 };
  return game;
};

test('only a new owner is remembered, not an occupier', () => {
  const { s, p, f } = board();
  changeHands(s, p('b'), { occupier: f('me') + 1 });
  changeHands(s, p('c'), { owner: f('other') + 1 });
  expect(s.history.changes).toEqual([]);
  s.turn = 4;
  changeHands(s, p('b'), { owner: f('me') + 1, occupier: 0 });
  expect(s.history).toMatchObject({ since: 1, changes: [{ turn: 4, province: p('b'), owner: f('me') + 1, how: 'taken' }] });
  expect(s.history.first[p('b')]).toBe(f('other') + 1);
});

test('annexed land has joined, conquered land was taken, and only what is held at the end counts', () => {
  const { s, p, f } = board();
  changeHands(s, p('b'), { owner: f('me') + 1 });
  changeHands(s, p('c'), { owner: f('me') + 1 });
  changeHands(s, p('c'), { owner: f('other') + 1 });
  handOver(s, f('third'), f('me'), 'joined');
  // Lost and won back: it was there from the beginning.
  changeHands(s, p('a'), { owner: f('other') + 1 });
  changeHands(s, p('a'), { owner: f('me') + 1 });
  expect(tally(s)).toEqual({ taken: 1, joined: 1 });
});

test('changes of one month are one frame, and land lost again in it is not gained', () => {
  const { w, s, p, f } = board();
  const me = f('me') + 1;
  const take = (turn: number, province: string, owner = me) => { s.turn = turn; changeHands(s, p(province), { owner }); };
  take(4, 'b'); take(5, 'c'); take(6, 'c', f('other') + 1); take(10, 'd');
  s.turn = 11;
  const frames = framesOf(w, s);
  expect(frames.map(({ turn, gained }) => [turn, gained])).toEqual([[1, []], [1, []], [4, [p('b')]], [7, []], [10, [p('d')]]]);
  // Nothing has to be drawn again for a quiet month.
  expect(frames[3]?.owner).toBe(frames[2]?.owner);
  expect(frames[0]?.owner).toEqual(s.history.first);
  expect(frames.at(-1)?.owner).toEqual(s.owner);
});

test('without a calendar three turns are a month, and a game opened from an old file begins where it does', () => {
  const { w, s, p, f } = board();
  w.bundle.campaign.calendar = null;
  s.history = { since: 20, first: [...s.owner], changes: [] };
  s.turn = 24;
  changeHands(s, p('b'), { owner: f('me') + 1 });
  expect(framesOf(w, s).map(({ turn, gained }) => [turn, gained])).toEqual([[20, []], [20, []], [23, [p('b')]]]);
});

test('a game that ends in its first month has two frames', () => {
  const { w, s, p, f } = board();
  changeHands(s, p('b'), { owner: f('me') + 1 });
  s.turn = 2;
  expect(framesOf(w, s).map(({ gained }) => gained)).toEqual([[], [p('b')]]);
});

const months = (count: number, busy: number): Frame[] => Array.from({ length: count + 1 }, (_, i) => ({ turn: i, owner: [], gained: i > 0 && i <= busy ? [0] : [] }));
const sum = (list: number[]) => list.reduce((all, one) => all + one, 0);

test('quiet months pass quickly', () => {
  expect(paceOf(months(4, 2))).toEqual([450, 450, 450, 30, 30]);
});

test('a long game is still told in 12 seconds, busy months as much longer than quiet ones as ever', () => {
  const pace = paceOf(months(134, 60));
  expect(sum(pace)).toBeCloseTo(12_000);
  expect(pace[1]! / pace[100]!).toBeCloseTo(15);
  expect(sum(paceOf(months(134, 60), 5000))).toBeCloseTo(5000);
});

test('the end is set beside history, by the year', () => {
  const { w, s } = board();
  const { campaign } = w.bundle;
  campaign.unification = { year: 968, text: 'So it was.' };
  s.turn = 72;
  expect(againstHistory(campaign, s)).toBeNull();
  s.outcome = 'won';
  const gapAt = (turn: number) => againstHistory(campaign, { ...s, turn })?.gap;
  expect([72, 73, 108, 109].map(gapAt)).toEqual([-1, 0, 0, 1]);
  expect(againstHistory(campaign, s)).toEqual({ first: 966, history: 968, own: 967, gap: -1 });
  expect(againstHistory({ ...campaign, calendar: null }, s)).toBeNull();
  expect(againstHistory({ ...campaign, unification: null }, s)).toBeNull();
});
