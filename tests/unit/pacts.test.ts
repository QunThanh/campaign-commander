import { describe, expect, test } from 'vitest';
import type { GameState } from '../../src/core/state.ts';
import { sectionsOf, type SectionId, type Sign } from '../../src/ui/pacts.ts';
import { testGame } from '../helpers/world.ts';

const [ME, FOE, THIRD, FOURTH] = [0, 1, 2, 3];
/** Four countries that have nothing to do with each other, in turn 10. */
const board = (more: Partial<GameState> = {}) => {
  const { w, s } = testGame({ links: 'a-b b-c c-d', factions: { me: 'a', foe: 'b', third: 'c', fourth: 'd' } });
  Object.assign(s, { turn: 10 }, more);
  const of = (faction: number): Partial<Record<SectionId, Sign[]>> => Object.fromEntries(sectionsOf(w, s, faction).map(({ id, signs }) => [id, signs]));
  return { w, s, of };
};
const stake = { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0, killedBy: {} };
const war = (a: number, b: number, since: number): GameState['wars'][number] => ({ sides: [a, b], since, stakes: [stake, stake], helpers: [[], []], quiet: [0, 0] });

describe('each kind of sign, seen from both sides', () => {
  test('nothing to do with anybody', () => {
    expect(board().of(ME)).toEqual({});
  });

  test('a war, with the turn it began', () => {
    const { of } = board({ wars: [war(ME, FOE, 3), war(THIRD, ME, 5)] });
    expect(of(ME)).toEqual({ war: [{ kind: 'war', on: FOE, count: 3 }, { kind: 'war', on: THIRD, count: 5 }] });
    expect(of(FOE)).toEqual({ war: [{ kind: 'war', on: ME, count: 3 }] });
    expect(of(FOURTH)).toEqual({});
  });

  test('a lord sees its vassal, a vassal its lord, and both their allies after that', () => {
    const { s, of } = board({ alliances: [{ sides: [FOE, ME], until: 23, since: 1 }] });
    s.factions[THIRD]!.lord = ME;
    expect(of(ME)).toEqual({ bound: [{ kind: 'vassal', on: THIRD, count: null }, { kind: 'ally', on: FOE, count: 13 }] });
    expect(of(THIRD)).toEqual({ bound: [{ kind: 'lord', on: ME, count: null }] });
    expect(of(FOE)).toEqual({ bound: [{ kind: 'ally', on: ME, count: 13 }] });
  });

  test('what a country is doing is shown at itself only', () => {
    const { of } = board({
      annexations: [{ by: ME, of: THIRD, left: 3, perTurn: 100, prices: {} }],
      efforts: [{ from: ME, to: FOE, kind: 'provoke', until: 18 }, { from: ME, to: FOURTH, kind: 'improve', until: 20 }],
    });
    expect(of(ME)).toEqual({ doing: [{ kind: 'improve', on: FOURTH, count: 10 }, { kind: 'provoke', on: FOE, count: 8 }, { kind: 'annex', on: THIRD, count: 3 }] });
    for (const other of [FOE, THIRD, FOURTH]) expect(of(other)).toEqual({});
  });

  test('a peace that still holds, friends and foes', () => {
    const { of } = board({ truces: [{ sides: [FOE, ME], until: 17 }], opinions: { '0-2': 35, '0-3': -71 } });
    expect(of(ME)).toEqual({ standing: [{ kind: 'truce', on: FOE, count: 7 }, { kind: 'friend', on: THIRD, count: 35 }, { kind: 'hostile', on: FOURTH, count: -71 }] });
    expect(of(FOE)).toEqual({ standing: [{ kind: 'truce', on: ME, count: 7 }] });
    expect(of(THIRD)).toEqual({ standing: [{ kind: 'friend', on: ME, count: 35 }] });
  });
});

test('friends begin at 30, foes at -60', () => {
  const { of } = board({ opinions: { '0-1': 29, '0-2': -59 } });
  expect(of(ME)).toEqual({});
  expect(board({ opinions: { '0-1': 30, '0-2': -60 } }).of(ME)).toEqual({ standing: [{ kind: 'friend', on: FOE, count: 30 }, { kind: 'hostile', on: THIRD, count: -60 }] });
});

test('sections go from war to feelings', () => {
  const { w, s } = board({
    wars: [war(ME, FOE, 3)], alliances: [{ sides: [ME, THIRD], until: 23, since: 1 }], efforts: [{ from: ME, to: FOURTH, kind: 'improve', until: 20 }], opinions: { '0-3': 40 },
  });
  expect(sectionsOf(w, s, ME).map(({ id }) => id)).toEqual(['war', 'bound', 'doing', 'standing']);
});

describe('no country is named twice for what it is', () => {
  test.each<[string, (s: GameState) => void]>([
    ['at war', (s) => { s.wars = [war(ME, FOE, 3)]; }],
    ['the lord', (s) => { s.factions[ME]!.lord = FOE; }],
    ['a vassal', (s) => { s.factions[FOE]!.lord = ME; }],
    ['an ally', (s) => { s.alliances = [{ sides: [ME, FOE], until: 23, since: 1 }]; }],
    ['in a truce', (s) => { s.truces = [{ sides: [ME, FOE], until: 17 }]; }],
  ])('%s: neither friend nor foe, but still what is being done with it', (_, change) => {
    for (const opinion of [80, -80]) {
      const { s, of } = board({ opinions: { '0-1': opinion }, efforts: [{ from: ME, to: FOE, kind: 'improve', until: 12 }] });
      change(s);
      const all = Object.values(of(ME)).flat();
      expect(all.map(({ kind }) => kind)).not.toContain('friend');
      expect(all.map(({ kind }) => kind)).not.toContain('hostile');
      expect(of(ME).doing).toEqual([{ kind: 'improve', on: FOE, count: 2 }]);
      expect(all).toHaveLength(2);
    }
  });

  test('two treaties with one country are one sign, with the later end', () => {
    expect(board({ truces: [{ sides: [ME, FOE], until: 12 }, { sides: [FOE, ME], until: 20 }] }).of(ME)).toEqual({ standing: [{ kind: 'truce', on: FOE, count: 10 }] });
    expect(board({ truces: [{ sides: [ME, FOE], until: 20 }, { sides: [FOE, ME], until: 12 }] }).of(ME)).toEqual({ standing: [{ kind: 'truce', on: FOE, count: 10 }] });
  });

  test('a treaty that has run out is gone', () => {
    expect(board({ truces: [{ sides: [ME, FOE], until: 10 }] }).of(ME)).toEqual({});
  });

  test('a treaty with an ally, a vassal or the lord says nothing new', () => {
    const { s, of } = board({ truces: [{ sides: [ME, FOE], until: 20 }, { sides: [ME, THIRD], until: 20 }], alliances: [{ sides: [ME, FOE], until: 23, since: 1 }] });
    s.factions[THIRD]!.lord = ME;
    expect(of(ME)).toEqual({ bound: [{ kind: 'vassal', on: THIRD, count: null }, { kind: 'ally', on: FOE, count: 13 }] });
    expect(of(THIRD)).toEqual({ bound: [{ kind: 'lord', on: ME, count: null }] });
  });
});

test('a country that is gone stands nowhere', () => {
  const { s, of } = board({
    wars: [war(ME, FOE, 3)], alliances: [{ sides: [ME, FOE], until: 23, since: 1 }], truces: [{ sides: [ME, FOE], until: 17 }], opinions: { '0-1': 50 },
    efforts: [{ from: ME, to: FOE, kind: 'improve', until: 12 }], annexations: [{ by: ME, of: FOE, left: 3, perTurn: 1, prices: {} }],
  });
  s.factions[FOE]!.lord = ME;
  s.factions[FOE]!.alive = false;
  expect(of(ME)).toEqual({});
  s.wars = s.alliances = s.truces = [];
  s.factions[ME]!.lord = FOE;
  expect(of(ME)).toEqual({});
});

test('looking changes nothing', () => {
  const { w, s } = board({ wars: [war(ME, FOE, 3)], truces: [{ sides: [ME, THIRD], until: 12 }, { sides: [ME, THIRD], until: 20 }], opinions: { '0-3': 50 } });
  const before = structuredClone(s);
  sectionsOf(w, s, ME);
  expect(s).toEqual(before);
});
