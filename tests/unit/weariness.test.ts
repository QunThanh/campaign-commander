import { expect, test } from 'vitest';
import { demandProblem, hasPrevailed, mayDemand } from '../../src/core/peace.ts';
import { testGame } from '../helpers/world.ts';

const [ME, FOE] = [0, 1];
/** A war that began in turn 5, in which nothing has happened but what `killed` says. Time counts after 10 turns, 3% each. */
const war = (turns: number, killed = 0) => {
  const game = testGame({ links: 'me-foe me-m2 foe-f2', factions: { me: 'me m2', foe: 'foe f2' }, wars: ['me-foe'] });
  Object.assign(game.w.bundle.balance.peace, { wearyAfter: 10, wearyPerTurn: 0.03 });
  const [one] = game.s.wars;
  one!.since = 5;
  Object.assign(one!.stakes[1], { landPoints: 10, men: 10_000, killed: killed * 1000 });
  game.s.turn = 5 + turns;
  const score = (who: number) => game.w.rules.peace.score(game.w, game.s, one!, who);
  return { ...game, one: one!, score };
};
const progress = (turns: number, killed = 0, who = ME) => Number(war(turns, killed).score(who).progress.toFixed(6));

test('a war that drags on brings both sides closer to its end', () => {
  expect([0, 10, 11, 20].map((turns) => progress(turns))).toEqual([0, 0, 0.03, 0.3]);
  expect([progress(20, 4), progress(20, 4, FOE)]).toEqual([0.5, 0.3]);
  expect([progress(37, 20), progress(200)]).toEqual([1, 1]);
});

test('time earns no points', () => {
  expect([war(0, 4).score(ME).points, war(30, 4).score(ME).points, war(200).score(ME).points]).toEqual([4, 4, 0]);
});

test('whoever is ahead gets there first, and may ask for no more than it has earned', () => {
  const may = (turns: number, who: number) => { const { w, s, one } = war(turns, 6); return mayDemand(w, s, one, who); };
  expect([may(26, ME), may(27, ME), may(27, FOE), may(37, FOE)]).toEqual([false, true, false, true]);
  const { w, s, one } = war(27, 6);
  s.factions[FOE]!.money = 1e6;
  const price = w.rules.peace.moneyPerPoint(w);
  const ask = (money: number) => demandProblem(w, s, one, ME, { provinces: [], men: 0, money });
  expect([ask(6 * price), ask(6 * price + 1)]).toEqual([null, 'points']);
});

test('without the numbers of a rule pack for it time changes nothing', () => {
  const { w, score } = war(200);
  w.bundle.balance.peace.wearyPerTurn = 0;
  expect(score(ME).progress).toBe(0);
});

test('whoever is punished gets out of a war that drags on, later than the others could end it', () => {
  const { w, s, one } = war(0);
  w.bundle.balance.tyranny = { ...testGame({ links: 'me', factions: { me: 'me' }, tyrants: true }).w.bundle.balance.tyranny! };
  one.isPunitive = true;
  const first = (is: () => boolean) => { for (s.turn = 5; s.turn < 99 && !is(); s.turn++); return s.turn - 5; };
  expect([first(() => mayDemand(w, s, one, ME)), first(() => hasPrevailed(w, s, one, FOE))]).toEqual([27, 37]);
});
