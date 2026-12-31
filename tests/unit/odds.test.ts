import { expect, test } from 'vitest';
import { changeOpinion, opinionOf } from '../../src/core/relations.ts';
import { callRows, oddsOf } from '../../src/ui/odds.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const [ME, FOE, PAL, MATE, MINE, THEIRS, FRIEND] = [0, 1, 2, 3, 4, 5, 6];
/** I have two allies and a vassal, the enemy has a vassal and an ally. Their strengths are those of the spec, with some more. */
const board = (more: Partial<Setup> = {}): TestGame => {
  const game = testGame({
    links: 'a-b b-c c-d d-e e-f f-g', factions: { me: 'a', foe: 'b', pal: 'c', mate: 'd', mine: 'e', theirs: 'f', friend: 'g' },
    alliances: ['me-pal', 'me-mate', 'foe-friend'], vassals: ['me-mine', 'foe-theirs'], ...more,
  });
  game.w.rules = { ...game.w.rules, peace: { ...game.w.rules.peace, strengths: () => [40, 20, 15, 8, 2, 6, 12] } };
  return game;
};

test('what is sure and what may still come, before a war', () => {
  const { w, s } = board();
  const { ours, theirs, percent } = oddsOf(w, s, FOE, []);
  expect(ours).toEqual({ sure: 42, maybe: 0, members: [{ faction: ME, strength: 40, role: 'main' }, { faction: MINE, strength: 2, role: 'vassal' }] });
  expect(theirs).toEqual({
    sure: 26, maybe: 12, members: [{ faction: FOE, strength: 20, role: 'main' }, { faction: THEIRS, strength: 6, role: 'vassal' }, { faction: FRIEND, strength: 12, role: 'callable' }],
  });
  // 42 of 80.
  expect(percent).toBe(53);
});

test('every ally that is ticked makes the own side stronger at once', () => {
  const { w, s } = board();
  const percents = [[], [PAL], [PAL, MATE]].map((called) => oddsOf(w, s, FOE, called).percent);
  expect(percents).toEqual([53, 60, 63]);
  expect(oddsOf(w, s, FOE, [PAL]).ours).toMatchObject({ sure: 42, maybe: 15 });
});

test('nobody has anything: even', () => {
  const { w, s } = board();
  w.rules = { ...w.rules, peace: { ...w.rules.peace, strengths: () => [0, 0, 0, 0, 0, 0, 0] } };
  expect(oddsOf(w, s, FOE, []).percent).toBe(50);
});

test('who has joined already is sure, on both sides, with its vassals', () => {
  const { w, s } = board({ wars: ['me-foe'], helpers: ['me-foe:pal', 'foe-me:friend'], vassals: ['me-mine', 'foe-theirs', 'pal-mate'], alliances: ['me-pal', 'foe-friend'] });
  const { ours, theirs } = oddsOf(w, s, FOE, []);
  expect(ours.members.map(({ faction, role }) => [faction, role])).toEqual([[ME, 'main'], [MINE, 'vassal'], [PAL, 'helper'], [MATE, 'vassal']]);
  expect([ours.sure, ours.maybe, theirs.sure, theirs.maybe]).toEqual([65, 0, 38, 0]);
});

test('the side of somebody else, with the player as one who may come', () => {
  const { w, s } = board({ wars: ['pal-foe'] });
  const { ours } = oddsOf(w, s, FOE, [ME], PAL);
  expect(ours.members.map(({ faction, role }) => [faction, role])).toEqual([[PAL, 'main'], [ME, 'callable'], [MINE, 'callable']]);
  expect([ours.sure, ours.maybe]).toEqual([15, 42]);
});

test('an ally of the enemy that cannot be called does not count', () => {
  const { w, s } = board({ alliances: ['me-friend', 'foe-friend'] });
  expect(oddsOf(w, s, FOE, []).theirs.maybe).toBe(0);
});

test('a row for every ally and every vassal, and why somebody cannot be called', () => {
  const { w, s } = board();
  changeOpinion(w, s, ME, PAL, 70 - opinionOf(w, s, ME, PAL));
  s.refusals = [{ sides: [ME, MATE], until: s.turn + 3, isCall: true }];
  const [pal, mate, mine, ...others] = callRows(w, s, FOE);
  expect(others).toEqual([]);
  expect(pal).toMatchObject({ faction: PAL, strength: 15, problem: null, wait: 0, isVassal: false });
  const seen = w.rules.relations.joinChance(w, s, ME, PAL, FOE, false);
  expect([pal?.chance, pal?.reasons]).toEqual([seen.chance, seen.reasons]);
  expect(mate).toEqual({ faction: MATE, strength: 8, chance: null, reasons: [], problem: 'tooSoon', wait: 3, isVassal: false });
  expect(mine).toEqual({ faction: MINE, strength: 2, chance: null, reasons: [], problem: null, wait: 0, isVassal: true });
});

test('in a war that goes on they know who began it', () => {
  const reasons = (war: string) => { const { w, s } = board({ wars: [war] }); return callRows(w, s, FOE)[0]?.reasons.map(({ reason }) => reason); };
  expect(reasons('foe-me')).toContain('attacked');
  expect(reasons('me-foe')).not.toContain('attacked');
});
