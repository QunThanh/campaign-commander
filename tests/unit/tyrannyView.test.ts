import { describe, expect, test } from 'vitest';
import { applyCommand } from '../../src/core/commands.ts';
import { Game } from '../../src/core/game.ts';
import { startWar } from '../../src/core/peace.ts';
import { punish } from '../../src/core/punish.ts';
import type { TurnEvent } from '../../src/core/state.ts';
import { gainOfLand } from '../../src/core/tyranny.ts';
import { newDraft, newTerms, viewDraft, viewTerms } from '../../src/ui/demand.ts';
import { frontsOf } from '../../src/ui/fronts.ts';
import { gatherStops, stopActs } from '../../src/ui/stops.ts';
import { gainInWar, membersOf, tyrannyOf } from '../../src/ui/tyranny.ts';
import { eventWords, stopActWords, stopWords, tyrannyWords } from '../../src/ui/words.ts';
import { testGame, type Setup } from '../helpers/world.ts';

const [ME, ONE, TWO, FAR] = [0, 1, 2, 3];
const board = (more: Partial<Setup> = {}) => {
  const made = testGame({ links: 'me-m2 me-one m2-two two-far', factions: { me: 'me m2', one: 'one', two: 'two', far: 'far' }, tyrants: true, ...more });
  const game = new Game(made.w, made.s, async (state) => ({ state, events: [] }));
  return { ...made, game };
};
/** The player is punished by both of its neighbours. */
const punished = () => {
  const made = board();
  made.s.factions[ME]!.tyranny = 100;
  const events = punish(made.w, made.s, ME);
  return { ...made, events, leader: made.s.wars[0]!.sides[0] };
};

describe('the bar', () => {
  test('changes its colour where the rules say so', () => {
    const { w, s } = board();
    const toneAt = (value: number) => { s.factions[ME]!.tyranny = value; return tyrannyOf(w, s, ME)?.tone; };
    expect([0, 49.9, 50, 74.9, 75, 100].map(toneAt)).toEqual(['calm', 'calm', 'warm', 'warm', 'hot', 'hot']);
  });
  test('is not there without such rules, nor for chieftains', () => {
    const { w, s } = board({ tyrants: false });
    expect(tyrannyOf(w, s, ME)).toBeNull();
    const other = board({ chieftains: ['far'] });
    expect(tyrannyOf(other.w, other.s, FAR)).toBeNull();
  });
  test('of a vassal is that of its lord', () => {
    const { w, s } = board({ vassals: ['one-two'] });
    s.factions[ONE]!.tyranny = 30;
    expect(tyrannyOf(w, s, TWO)?.value).toBe(30);
  });
  test('grows to 100 at most, and not at all while others punish', () => {
    const { w, s } = board();
    s.factions[ME]!.tyranny = 90;
    expect(tyrannyOf(w, s, ME, 15)?.more).toBe(10);
    const { w: w2, s: s2 } = punished();
    s2.factions[ME]!.tyranny = 50;
    expect(tyrannyOf(w2, s2, ME, 15)?.more).toBe(0);
  });
  test('tells what has changed it, where it stands, and never more than is true', () => {
    const { w, s } = board();
    s.factions[ME]!.tyranny = 62.36;
    const told = (events: TurnEvent[] = []) => tyrannyWords(w, s, tyrannyOf(w, s, ME)!, events);
    expect(told().value).toBe('62,3%');
    expect(told().lines).toEqual([['Hòa bình', '−0,5']]);
    expect(told().steps.map(({ isNow }) => isNow)).toEqual([true, false, false]);
    const events: TurnEvent[] = [{ type: 'tyranny', faction: ME, by: 5, why: 'war' }, { type: 'tyranny', faction: ME, by: 2.5, why: 'land' }, { type: 'tyranny', faction: ME, by: 3, why: 'land' }, { type: 'tyranny', faction: ONE, by: 9, why: 'land' }];
    expect(told(events).lines).toEqual([['Tuyên chiến hợp lý', '+5'], ['Lấy đất bằng chiến tranh', '+5,5']]);
    s.factions[ME]!.tyranny = 99.99;
    expect(told().value).toBe('99,9%');
  });
});

describe('what an act would add', () => {
  test('a declared war: 5 with a reason, 15 without, as it then comes', () => {
    for (const [opinion, by] of [[0, 15], [-60, 5]] as const) {
      const { w, s } = board();
      s.factions[ME]!.tyranny = 20;
      s.opinions['0-1'] = opinion;
      const view = tyrannyOf(w, s, ME, gainInWar.declared(w, s, ONE));
      expect(view?.more).toBe(by);
      expect(applyCommand(w, s, { type: 'declareWar', on: ONE }).state.factions[ME]!.tyranny).toBe(20 + by);
    }
  });
  test('land by its worth, and nothing in a punishment', () => {
    const { w, s } = board({ wars: ['me-one'] });
    const war = s.wars[0]!;
    expect(gainInWar.land(w, s, war, [2])).toBe(gainOfLand(w, s, [2]));
    expect(gainInWar.land(w, s, war, [2])).toBeGreaterThan(0);
    expect(gainInWar.land(w, s, war, [2, 3])).toBeGreaterThan(gainInWar.land(w, s, war, [2]));
    war.isPunitive = true;
    expect(gainInWar.land(w, s, war, [2])).toBe(0);
  });
});

describe('whoever is punished', () => {
  test('has one pop-up with the names of all', () => {
    const { game, s, events, leader } = punished();
    const stops = gatherStops(s, events.filter(({ type }) => type === 'punished'));
    expect(stops).toHaveLength(1);
    const text = stopWords(game, stops[0]!);
    expect(text.title).toBe('2 nước cùng thảo phạt bạn');
    expect(text.text).toContain('Liên minh đạt 50% tiến độ thì được đòi đất. Bạn đạt 80% thì buộc được họ hòa');
    expect(text.party?.rows.map(({ faction }) => faction).sort()).toEqual([ONE, TWO]);
    expect(text.party?.rows[0]).toMatchObject({ faction: leader, note: expect.stringMatching(/^đứng đầu, sức \d+$/) });
    for (const act of stopActs(game.world, s, stops[0]!)) expect(stopActWords(game, stops[0]!, act).name).not.toBe('');
  });
  test('can only give', () => {
    const { w, s, leader } = punished();
    s.occupier[s.owner.indexOf(leader + 1)] = ME + 1;
    s.occupier[1] = leader + 1;
    const view = viewTerms(w, s, { ...newTerms(leader), asked: 500, offered: 300 });
    expect(view).toMatchObject({ takeable: [], giveable: [1], mayAsk: false, mayGive: true, terms: { money: -300 } });
  });
  test('has a front that says so', () => {
    const { w, s } = punished();
    expect(frontsOf(w, s)).toMatchObject([{ punished: ME, goals: [0.8, 0.5], canDemand: false }]);
  });
});

test('those who punish cannot give anything either', () => {
  const { w, s } = board({ wars: ['me-one'] });
  s.wars[0]!.isPunitive = true;
  s.occupier[0] = ONE + 1;
  expect(viewTerms(w, s, { ...newTerms(ONE), offered: 300 })).toMatchObject({ giveable: [], mayAsk: true, mayGive: false, terms: { money: 0 } });
});

test('the warning names who could come', () => {
  const { game, s } = board();
  s.factions[ME]!.tyranny = 78;
  const [stop] = gatherStops(s, [{ type: 'tyrannyWarning', faction: ME }]);
  const text = stopWords(game, stop!);
  expect(text.title).toBe('Các nước sắp cùng nhau đánh bạn');
  expect(text.party?.rows.map(({ faction }) => faction).sort()).toEqual([ONE, TWO]);
  expect(text.tyrant).toBe(ME);
});

test('whoever is asked to come along is told that a no costs nothing', () => {
  const { game, w, s } = board();
  s.factions[TWO]!.tyranny = 100;
  punish(w, s, TWO);
  const [stop] = gatherStops(s, []);
  expect(stop).toMatchObject({ scene: 'call', on: TWO });
  const text = stopWords(game, stop!);
  expect(text.title).toBe('Cùng thảo phạt two?');
  expect(text.figures).toEqual([]);
  expect(stopActs(w, s, stop!).map(({ kind }) => kind)).toEqual(['main', undefined]);
  expect(stopActs(w, s, stop!).map((act) => stopActWords(game, stop!, act))).toEqual([{ name: 'Tham gia', note: 'Không mất thân thiện với nước nào' }, { name: 'Từ chối', note: 'Không mất gì' }]);
});

test('somebody else who is punished is a line in the log, and its warning is none', () => {
  const { game } = board();
  expect(eventWords(game, { type: 'punished', faction: ONE, leader: TWO, helpers: [FAR] })).toBe('two cùng far tuyên chiến để thảo phạt one.');
  expect(eventWords(game, { type: 'tyrannyWarning', faction: ONE })).toBeNull();
});

test('neighbours and friends are told apart', () => {
  const { w, s } = board();
  expect(membersOf(w, s, [ONE, FAR], ME).map(({ role }) => role)).toEqual(['neighbour', 'friend']);
  expect(membersOf(w, s, [ONE, FAR], ME, ONE)[0]?.role).toBe('leader');
});

test('a new leader is a line in the log', () => {
  const { game } = board();
  expect(eventWords(game, { type: 'leads', faction: TWO, on: ONE })).toBe('two đứng đầu cuộc thảo phạt one.');
  expect(eventWords(game, { type: 'leads', faction: ME, on: ONE })).toBe('Bạn đứng đầu cuộc thảo phạt one.');
});

test('whoever is punished cannot be made a vassal at the table', () => {
  const g = testGame({ links: 'me-bad bad-b2', factions: { me: 'me', bad: 'bad b2' }, tyrants: true });
  g.corps('me', 'me', 9000);
  const war = startWar(g.w, g.s, 0, 1);
  Object.assign(war.stakes[1], { killed: 9000, men: 9000 });
  expect(viewDraft(g.w, g.s, newDraft(0, 1))?.canObey).toBe(true);
  war.isPunitive = true;
  expect(viewDraft(g.w, g.s, newDraft(0, 1))?.canObey).toBe(false);
});
