import { describe, expect, test } from 'vitest';
import { applyCommand } from '../../src/core/commands.ts';
import { experienceOf, nextRank, rankOf } from '../../src/core/experience.ts';
import { menOf, type Corps, type GameState } from '../../src/core/state.ts';
import { oddsOf } from '../../src/core/targets.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type Setup } from '../helpers/world.ts';

const attack = (to: number) => ({ order: { type: 'attack', to } }) as const;
const winsOf = (s: GameState, corps: Corps) => s.corps.find(({ id }) => id === corps.id)?.wins;
/** Without luck, without recruits who would thin out the experience, and with every win counting for one. */
const board = (setup: Partial<Setup> = {}) => {
  const game = testGame({ links: 'a-b b-c', factions: { me: 'a', enemy: 'b c' }, wars: ['me-enemy'], people: { a: 0, b: 0, c: 0 }, ...setup });
  Object.assign(game.w.bundle.balance.combat, { luck: 0, closeWinBonus: 0 });
  return game;
};

describe('ranks', () => {
  test('come with 2, 5, 10 and 15 wins', () => {
    const { w: { bundle: { balance } }, corps } = board();
    const at = (wins: number) => corps('me', 'a', 1000, { wins });
    expect([0, 1.999, 2, 4, 5, 9, 10, 14, 15, 40].map((wins) => rankOf(balance, at(wins)))).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect([0, 2, 5, 10, 15].map((wins) => experienceOf(balance, at(wins)))).toEqual([1, 1.03, 1.06, 1.09, 1.12]);
    expect([nextRank(balance, at(3))?.wins, nextRank(balance, at(15))]).toEqual([5, null]);
  });

  test('add to attack and defence alike, for every country, but not to the damage done to walls', () => {
    const { w, s, p, corps } = board();
    const { combat } = w.rules;
    for (const name of ['me', 'enemy']) {
      const [fresh, tried] = [corps(name, 'a', 1000), corps(name, 'a', 1000, { wins: 15 })];
      expect(combat.attackPower(w, s, [tried], p('b')) / combat.attackPower(w, s, [fresh], p('b'))).toBeCloseTo(1.12, 9);
      expect(combat.fieldPower(w, s, [tried]) / combat.fieldPower(w, s, [fresh])).toBeCloseTo(1.12, 9);
      expect(combat.wallDamage(w, [tried], false)).toBe(combat.wallDamage(w, [fresh], false));
    }
  });
});

describe('a win', () => {
  test('is a province taken from the corps that held it', () => {
    const { w, s, p, corps } = board();
    const [one, two] = [corps('me', 'a', 9000, attack(p('b'))), corps('me', 'a', 5000, attack(p('b')))];
    const [idle, beaten] = [corps('me', 'a', 1000), corps('enemy', 'b', 2000)];
    const { state } = runTurn(w, s);
    expect(state.occupier[p('b')]).toBe(1);
    expect([one, two, idle, beaten].map((each) => winsOf(state, each))).toEqual([1, 1, 0, 0]);
  });

  test('is not a province that no corps holds, whoever owns it', () => {
    for (const factions of [{ me: 'a', enemy: 'b c' }, { me: 'a', enemy: 'c' }]) {
      const { w, s, p, corps } = board({ factions });
      const mine = corps('me', 'a', 9000, attack(p('b')));
      const { state } = runTurn(w, s);
      expect(state.corps[0]?.at).toBe(p('b'));
      expect(winsOf(state, mine)).toBe(0);
    }
  });

  test('is an attack that was beaten off, for everybody who helped to hold the province', () => {
    const { w, s, p, corps } = board({ links: 'a-b b-c b-f', factions: { me: 'a', enemy: 'b c', friend: 'f' }, alliances: ['enemy-friend'] });
    const mine = corps('me', 'a', 1000, attack(p('b')));
    const [holder, helper] = [corps('enemy', 'b', 6000), corps('friend', 'b', 3000)];
    const { state } = runTurn(w, s);
    expect([holder, helper, mine].map((each) => winsOf(state, each))).toEqual([1, 1, 0]);
  });

  test('is a clash on the road', () => {
    const { w, s, p, corps } = board({ links: 'a-b b-c c-d', factions: { me: 'a', enemy: 'd b c' } });
    const mine = corps('me', 'a', 9000, attack(p('c')));
    const enemy = corps('enemy', 'b', 1000);
    const { state } = runTurn(w, s);
    expect([winsOf(state, mine), winsOf(state, enemy)]).toEqual([1, 0]);
  });

  test('counts for up to two, the closer the fight was', () => {
    const { w, s, p, corps } = board();
    w.bundle.balance.combat.closeWinBonus = 1;
    expect([0, 0.5, 1].map((ratio) => w.rules.combat.winWorth(w, ratio))).toEqual([1, 1.5, 2]);
    const worth = (men: number) => {
      s.corps = [];
      const mine = corps('me', 'a', men, attack(p('b')));
      corps('enemy', 'b', 5000);
      return winsOf(runTurn(w, s).state, mine)!;
    };
    const [hard, easy] = [worth(9000), worth(60_000)];
    expect(hard).toBeGreaterThan(1.7);
    expect(easy).toBeLessThan(1.2);
    expect(easy).toBeGreaterThan(1);
  });

  test('is not a bombardment', () => {
    const { w, s, p, corps } = board({ buildings: { b: ['wall'] } });
    const guns = corps('me', 'a', 1000, { class: 'siege', order: { type: 'bombard', to: p('b') } });
    corps('enemy', 'b', 1000);
    const { state } = runTurn(w, s);
    expect(state.wall[p('b')]).toBeLessThan(100);
    expect(winsOf(state, guns)).toBe(0);
  });
});

describe('experience belongs to the men', () => {
  test('recruits thin it out', () => {
    const { w, s, corps } = board({ people: { a: 10_000, b: 0, c: 0 }, wars: [] });
    const mine = corps('me', 'a', 900, { wins: 5 });
    const { state } = runTurn(w, s);
    expect(menOf(state.corps[0]!)).toBe(1000);
    expect(winsOf(state, mine)).toBeCloseTo(4.5, 3);
  });

  test('losses leave it as it is', () => {
    const { w, s, p, corps } = board();
    const mine = corps('me', 'a', 9000, { wins: 5, ...attack(p('b')) });
    corps('enemy', 'b', 5000);
    const { state } = runTurn(w, s);
    expect(menOf(state.corps[0]!)).toBeLessThan(9000);
    expect(winsOf(state, mine)).toBe(6);
  });

  test('a merge gives the average by men, equal ones keep theirs exactly', () => {
    const merged = (wins: [number, number]) => {
      const { w, s, corps } = board({ wars: [] });
      const target = corps('me', 'a', 3000, { wins: wins[0] });
      corps('me', 'a', 1000, { wins: wins[1], order: { type: 'merge', into: target.id } });
      return runTurn(w, s).state.corps.map((one) => one.wins);
    };
    expect(merged([2, 10])).toEqual([4]);
    expect(merged([5, 5])).toEqual([5]);
  });

  test('both halves of a split corps keep it', () => {
    const { w, s, corps } = board();
    const mine = corps('me', 'a', 2000, { wins: 7 });
    expect(applyCommand(w, s, { type: 'split', corps: mine.id }).state.corps.map((one) => one.wins)).toEqual([7, 7]);
  });

  test('the last men of a chieftain bring theirs along', () => {
    const { w, s, p, corps } = board({ factions: { me: 'a', chief: 'b c' }, chieftains: ['chief'], wars: ['me-chief'] });
    corps('me', 'a', 9000, attack(p('b')));
    corps('chief', 'b', 500, { wins: 10 });
    const { state } = runTurn(w, s);
    expect(state.corps).toHaveLength(1);
    expect(state.corps[0]!.wins).toBeGreaterThan(1);
    expect(state.corps[0]!.wins).toBeLessThan(2);
  });
});

test('the odds do not tell how experienced a foreign corps is', () => {
  const odds = (wins: number) => {
    const { w, s, p, corps } = board();
    const mine = corps('me', 'a', 5000, attack(p('b')));
    corps('enemy', 'b', 5000, { wins });
    return oddsOf(w, s, mine, p('b'));
  };
  expect(odds(15)).toEqual(odds(0));
});
