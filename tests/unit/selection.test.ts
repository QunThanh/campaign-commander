import { expect, test } from 'vitest';
import { NOTHING_SELECTED, select, type Selection } from '../../src/ui/selection.ts';
import { testGame } from '../helpers/world.ts';

const game = () => testGame({ links: 'a-b b-c', factions: { me: 'a', other: 'b', third: 'c' } });
const some = (more: Partial<Selection>): Selection => ({ ...NOTHING_SELECTED, ...more });

test('picking something new drops what was going on before', () => {
  const before = some({ province: 1, corps: 7, faction: 2, action: 'attack', confirmWar: { on: 1, attack: 1 } });
  expect(select(before, { type: 'picked', province: 0, corps: 3 })).toEqual(some({ province: 0, corps: 3 }));
});

test('an action asks for a target, a war is confirmed on top of it', () => {
  const chosen = select(some({ province: 0, corps: 1 }), { type: 'action', action: 'attack' });
  const asked = select(chosen, { type: 'askWar', on: 1, attack: 1 });
  expect(asked).toEqual(some({ province: 0, corps: 1, action: 'attack', confirmWar: { on: 1, attack: 1 } }));
  expect(select(asked, { type: 'done' })).toEqual(some({ province: 0, corps: 1 }));
});

test('Escape goes back one step at a time', () => {
  const steps = [some({ province: 0, corps: 1, faction: 1, action: 'attack', confirmWar: { on: 1, attack: 1 } })];
  for (let i = 0; i < 5; i++) steps.push(select(steps.at(-1)!, { type: 'escape' }));
  expect(steps.slice(1)).toEqual([
    some({ province: 0, corps: 1, faction: 1, action: 'attack' }), some({ province: 0, corps: 1, faction: 1 }), some({ province: 0, corps: 1 }), NOTHING_SELECTED, NOTHING_SELECTED,
  ]);
});

test('a corps that is gone is no longer selected, its province still is', () => {
  const { s, corps } = game();
  const mine = corps('me', 'a', 1000);
  const selected = some({ province: 0, corps: mine.id, action: 'move' });
  expect(select(selected, { type: 'stateChanged', state: s })).toBe(selected);
  s.corps = [];
  expect(select(selected, { type: 'stateChanged', state: s })).toEqual(some({ province: 0 }));
});

test('the corps of a former ally is no longer open to look at', () => {
  const g = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, alliances: ['me-other'] });
  const selected = some({ province: 1, corps: g.corps('other', 'b', 1000).id });
  expect(select(selected, { type: 'stateChanged', state: g.s })).toBe(selected);
  g.s.alliances = [];
  expect(select(selected, { type: 'stateChanged', state: g.s })).toEqual(some({ province: 1 }));
});

test('the place that is looked at moves along with the selected corps', () => {
  const { s, corps } = game();
  const mine = corps('me', 'a', 1000);
  mine.at = 1;
  expect(select(some({ province: 0, corps: mine.id }), { type: 'stateChanged', state: s })).toEqual(some({ province: 1, corps: mine.id }));
  expect(select(some({ province: 0 }), { type: 'stateChanged', state: s })).toEqual(some({ province: 0 }));
});

test('closing the panel of a country closes the question about a war with it too', () => {
  const open = some({ province: 2, faction: 1, confirmWar: { on: 1, attack: null } });
  expect(select(open, { type: 'closeFaction' })).toEqual(some({ province: 2 }));
});

test('a corps in a fight keeps its panel but not its unfinished order', () => {
  const { s, corps } = game();
  const mine = corps('me', 'a', 1000, { engaged: true });
  expect(select(some({ province: 0, corps: mine.id, action: 'attack' }), { type: 'stateChanged', state: s })).toEqual(some({ province: 0, corps: mine.id }));
});

test('a country that is gone closes its panel and the question about a war with it', () => {
  const { s } = game();
  const selected = some({ province: 2, faction: 1, confirmWar: { on: 1, attack: null } });
  expect(select(selected, { type: 'stateChanged', state: s })).toBe(selected);
  s.factions[1]!.alive = false;
  expect(select(selected, { type: 'stateChanged', state: s })).toEqual(some({ province: 2 }));
});

test('the question about a war is over once there is one', () => {
  const g = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, wars: ['me-other'] });
  expect(select(some({ faction: 1, confirmWar: { on: 1, attack: null } }), { type: 'stateChanged', state: g.s })).toEqual(some({ faction: 1 }));
});

test('demands for peace are dropped before anything else, and with the war itself', () => {
  const g = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, wars: ['me-other'] });
  const draft = { from: 1, provinces: [1], men: 0 };
  const drafting = select(some({ faction: 1 }), { type: 'draft', draft });
  expect(drafting).toEqual(some({ faction: 1, draft }));
  expect(select(drafting, { type: 'escape' })).toEqual(some({ faction: 1 }));
  expect(select(drafting, { type: 'done' })).toEqual(some({ faction: 1 }));
  expect(select(drafting, { type: 'stateChanged', state: g.s })).toBe(drafting);
  g.s.wars = [];
  expect(select(drafting, { type: 'stateChanged', state: g.s })).toEqual(some({ faction: 1 }));
});
