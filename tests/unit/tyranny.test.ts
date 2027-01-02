import { describe, expect, test } from 'vitest';
import { applyCommand } from '../../src/core/commands.ts';
import { declareWar, eliminate, signPeace } from '../../src/core/peace.ts';
import { opinionOf } from '../../src/core/relations.ts';
import { signTerms } from '../../src/core/settlement.ts';
import type { Demand, GameState, TurnEvent } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { addTyranny, advanceTyranny, bordersOfGroup, gainOfLand, gainOfWar, isPunished } from '../../src/core/tyranny.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

/** Empty land that only makes the map larger. */
const REST = Array.from({ length: 31 }, (_, i) => `r${i}`);
/** Three capitals of 10 points and 35 provinces of 2: 100 points, so that a province is 2% of the map. */
const board = (more: Partial<Setup> = {}): TestGame => testGame({
  links: `home-x x-y y-seat home-z z-hall home-empty ${REST.join(' ')}`, factions: { me: 'home', foe: 'seat x y', third: 'hall z' }, tyrants: true, ...more,
});
const [ME, FOE, THIRD] = [0, 1, 2];
const of = (s: GameState, faction: number): number => s.factions[faction]!.tyranny;
const set = (s: GameState, faction: number, value: number): void => { s.factions[faction]!.tyranny = value; };
const news = (events: readonly TurnEvent[]) => events.filter(({ type }) => type === 'tyranny' || type === 'tyrannyWarning');
/** The player has won against `on` and takes what it likes. */
const take = (game: TestGame, provinces: string[], more: Partial<Demand> = {}, on = FOE): TurnEvent[] => {
  const { w, s, p } = game;
  declareWar(w, s, ME, on, []);
  set(s, ME, 0);
  return signPeace(w, s, s.wars[0]!, ME, { provinces: provinces.map(p), men: 0, money: 0, ...more });
};

describe('what makes a tyrant', () => {
  test('a war with a reason counts less than one without', () => {
    const { w, s } = board();
    expect([gainOfWar(w, true), gainOfWar(w, false)]).toEqual([5, 15]);
    expect(news(declareWar(w, s, ME, FOE, []))).toEqual([{ type: 'tyranny', faction: ME, by: 15, why: 'unjustWar' }]);
    s.opinions['0-2'] = -60;
    expect(news(declareWar(w, s, ME, THIRD, []))).toEqual([{ type: 'tyranny', faction: ME, by: 5, why: 'war' }]);
    expect([of(s, ME), of(s, FOE), of(s, THIRD)]).toEqual([20, 0, 0]);
  });

  test('land counts by its share of all points of the map', () => {
    const { w, s, p } = board();
    expect(gainOfLand(w, s, [p('x')])).toBe(8);
    expect(gainOfLand(w, s, [p('x'), p('seat')])).toBe(48);
    s.buildings[p('x')] = ['tower'];
    expect(gainOfLand(w, s, [p('x')])).toBe(11.88);
  });

  test('empty land and that of rebels count nothing', () => {
    const { w, s, p } = board();
    expect(gainOfLand(w, s, [p('empty')])).toBe(0);
    s.factions[FOE]!.isRebel = true;
    expect(gainOfLand(w, s, [p('x'), p('z')])).toBe(8);
  });

  test('a demand counts for everybody who gets land', () => {
    const game = board();
    const events = take(game, ['x', 'y'], { shares: [{ faction: THIRD, provinces: [game.p('seat')], money: 0 }] });
    expect([of(game.s, ME), of(game.s, THIRD)]).toEqual([16, 40]);
    expect(news(events)).toEqual([{ type: 'tyranny', faction: ME, by: 16, why: 'land' }, { type: 'tyranny', faction: THIRD, by: 40, why: 'land' }]);
  });

  test('so do terms, on both sides', () => {
    const { w, s, p } = board();
    declareWar(w, s, ME, FOE, []);
    set(s, ME, 0);
    [s.occupier[p('x')], s.occupier[p('home')]] = [ME + 1, FOE + 1];
    signTerms(w, s, ME, FOE, { take: [p('x')], give: [p('home')], money: 0 });
    expect([of(s, ME), of(s, FOE)]).toEqual([8, 40]);
  });

  test('land that is only occupied does not count', () => {
    const game = board({ wars: ['me-foe'] });
    const { w, s, p } = game;
    game.corps('me', 'home', 20_000, { order: { type: 'attack', to: p('x') } });
    const { state, events } = runTurn(w, s);
    expect([state.occupier[p('x')], of(state, ME), news(events)]).toEqual([ME + 1, 0, []]);
  });

  test('the land of a chieftain does, all of it with its seat', () => {
    const game = board({ factions: { me: 'home', tribe: 'x y', foe: 'seat', third: 'hall z' }, chieftains: ['tribe'], wars: ['me-tribe'] });
    const { w, s, p } = game;
    game.corps('me', 'home', 20_000, { order: { type: 'attack', to: p('x') } });
    const { state, events } = runTurn(w, s);
    expect(state.owner[p('y')]).toBe(ME + 1);
    // Another capital makes the map worth more, and with the chieftain the war is gone.
    expect(of(state, ME)).toBeCloseTo((4 * 100 * 12) / 108 - 0.5, 2);
    expect(news(events)).toHaveLength(1);
  });

  test('what a vassal does is done by its lord', () => {
    const game = board({ factions: { me: 'home', foe: 'seat x y', third: 'hall z', lord: 'r1' }, vassals: ['lord-me'] });
    declareWar(game.w, game.s, ME, FOE, []);
    expect([of(game.s, ME), of(game.s, 3)]).toEqual([0, 15]);
  });

  test('there is no more than 100, and chieftains are none', () => {
    const { w, s } = board({ chieftains: ['third'] });
    set(s, ME, 95);
    expect(addTyranny(w, s, ME, 48, 'land')).toEqual([{ type: 'tyranny', faction: ME, by: 5, why: 'land' }]);
    expect(addTyranny(w, s, ME, 48, 'land')).toEqual([]);
    expect(addTyranny(w, s, THIRD, 48, 'land')).toEqual([]);
    expect([of(s, ME), of(s, THIRD)]).toEqual([100, 0]);
  });

  test('a warning comes every time 75 is reached, and only then', () => {
    const { w, s } = board();
    const kinds = (by: number) => addTyranny(w, s, ME, by, 'land').map(({ type }) => type);
    set(s, ME, 70);
    expect([kinds(4), kinds(1), kinds(5)]).toEqual([['tyranny'], ['tyranny', 'tyrannyWarning'], ['tyranny']]);
    set(s, ME, 74.5);
    expect(kinds(5)).toEqual(['tyranny', 'tyrannyWarning']);
  });

  test('a country that is gone is nobody any more', () => {
    const { w, s } = board();
    set(s, FOE, 60);
    eliminate(w, s, FOE);
    expect(of(s, FOE)).toBe(0);
  });
});

describe('what the turns do', () => {
  test('peace calms everybody, war does not', () => {
    const { w, s } = board({ wars: ['me-foe'] });
    for (const faction of [ME, FOE, THIRD]) set(s, faction, 10);
    advanceTyranny(w, s);
    expect([of(s, ME), of(s, FOE), of(s, THIRD)]).toEqual([10, 10, 9.5]);
    set(s, THIRD, 0.25);
    advanceTyranny(w, s);
    expect(of(s, THIRD)).toBe(0);
  });

  test('a turn of the game does it once', () => {
    const { w, s } = board();
    set(s, ME, 10);
    expect(of(runTurn(w, s).state, ME)).toBe(9.5);
  });

  test('nothing changes while it is being punished', () => {
    const { w, s } = board({ wars: ['foe-me'] });
    expect(isPunished(s, ME)).toBe(false);
    s.wars[0]!.isPunitive = true;
    set(s, ME, 100);
    expect([isPunished(s, ME), isPunished(s, FOE)]).toEqual([true, false]);
    set(s, ME, 60);
    advanceTyranny(w, s);
    expect([addTyranny(w, s, ME, 10, 'land'), of(s, ME), opinionOf(w, s, ME, THIRD)]).toEqual([[], 60, 10]);
  });

  test('rules without it change nothing', () => {
    const game = board();
    const { w, s, p } = game;
    w.bundle.balance.tyranny = null;
    set(s, ME, 60);
    advanceTyranny(w, s);
    expect([gainOfWar(w, false), gainOfLand(w, s, [p('x')]), addTyranny(w, s, ME, 10, 'land')]).toEqual([0, 0, []]);
    expect(news(applyCommand(w, s, { type: 'declareWar', on: FOE }).events)).toEqual([]);
    expect([of(s, ME), opinionOf(w, s, ME, FOE)]).toEqual([60, 10]);
  });
});

describe('neighbours', () => {
  const after = (game: TestGame, tyranny: number): number[] => {
    const { w, s } = game;
    set(s, ME, tyranny);
    advanceTyranny(w, s);
    return s.factions.map((_, other) => (other === ME ? 0 : opinionOf(w, s, ME, other)));
  };

  test('come to hate a tyrant from 50 on', () => {
    expect([after(board(), 50), after(board(), 49.5)]).toEqual([[0, 8, 8], [0, 10, 10]]);
  });

  test('but not its allies and vassals, chieftains, and those far away', () => {
    expect(after(board({ alliances: ['me-foe'] }), 50)).toEqual([0, 10, 8]);
    expect(after(board({ vassals: ['me-foe'] }), 50)).toEqual([0, 10, 8]);
    expect(after(board({ chieftains: ['foe'] }), 50)).toEqual([0, 10, 8]);
    expect(after(board({ factions: { me: 'home', foe: 'seat x y', far: 'hall' } }), 50)).toEqual([0, 8, 10]);
  });

  test('the land of a vassal is a border as well, and a vassal speaks through its lord', () => {
    const chain = { links: `home-x x-y y-seat seat-hall hall-z ${REST.join(' ')} home-empty`, factions: { me: 'home', foe: 'seat x y', third: 'hall', lord: 'z' } };
    const own = board({ ...chain, vassals: ['me-foe'] });
    expect(bordersOfGroup(own.w, own.s, ME)).toEqual([THIRD]);
    expect(after(own, 50)).toEqual([0, 10, 8, 10]);
    const theirs = board({ ...chain, vassals: ['me-foe', 'lord-third'] });
    expect(bordersOfGroup(theirs.w, theirs.s, ME)).toEqual([3]);
    expect(after(theirs, 50)).toEqual([0, 10, 10, 8]);
  });

  test('a vassal is not hated for itself', () => {
    expect(after(board({ vassals: ['foe-me'] }), 80)).toEqual([0, 10, 10]);
  });
});
