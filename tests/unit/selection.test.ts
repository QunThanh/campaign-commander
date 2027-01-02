import { describe, expect, test } from 'vitest';
import type { RealmAct } from '../../src/core/commands.ts';
import { changeOpinion } from '../../src/core/relations.ts';
import { newDraft, newTerms } from '../../src/ui/demand.ts';
import { NOTHING_SELECTED, select, shownList, viewedOf, type Selection, type SelectionEvent } from '../../src/ui/selection.ts';
import { MAP_MODES, type MapMode } from '../../src/render/tints.ts';
import { testGame } from '../helpers/world.ts';

const game = () => testGame({ links: 'a-b b-c', factions: { me: 'a', other: 'b', third: 'c' } });
const { w: world } = game();
const some = (more: Partial<Selection>): Selection => ({ ...NOTHING_SELECTED, ...more });

test('picking something new drops what was going on before', () => {
  const before = some({ province: 1, corps: [7], faction: 2, action: 'attack', confirmWar: { on: 1, attack: 1 } });
  expect(select(before, { type: 'picked', province: 0, corps: 3, mode: 'countries', state: game().s })).toEqual(some({ province: 0, corps: [3] }));
});

test('an action asks for a target, a war is confirmed on top of it', () => {
  const chosen = select(some({ province: 0, corps: [1] }), { type: 'action', action: 'attack' });
  const asked = select(chosen, { type: 'askWar', on: 1, attack: 1 });
  expect(asked).toEqual(some({ province: 0, corps: [1], action: 'attack', confirmWar: { on: 1, attack: 1 } }));
  expect(select(asked, { type: 'done' })).toEqual(some({ province: 0, corps: [1] }));
});

test('Escape goes back one step at a time', () => {
  const steps = [some({ province: 0, corps: [1], faction: 1, action: 'attack', confirmWar: { on: 1, attack: 1 } })];
  for (let i = 0; i < 5; i++) steps.push(select(steps.at(-1)!, { type: 'escape' }));
  expect(steps.slice(1)).toEqual([
    some({ province: 0, corps: [1], faction: 1, action: 'attack' }), some({ province: 0, corps: [1], faction: 1 }), some({ province: 0, corps: [1] }), NOTHING_SELECTED, NOTHING_SELECTED,
  ]);
});

test('a corps that is gone is no longer selected, its province still is', () => {
  const { s, corps } = game();
  const mine = corps('me', 'a', 1000);
  const selected = some({ province: 0, corps: [mine.id], action: 'move' });
  expect(select(selected, { type: 'stateChanged', world, state: s })).toBe(selected);
  s.corps = [];
  expect(select(selected, { type: 'stateChanged', world, state: s })).toEqual(some({ province: 0 }));
});

test('the corps of a former ally is no longer open to look at', () => {
  const g = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, alliances: ['me-other'] });
  const selected = some({ province: 1, corps: [g.corps('other', 'b', 1000).id] });
  expect(select(selected, { type: 'stateChanged', world, state: g.s })).toBe(selected);
  g.s.alliances = [];
  expect(select(selected, { type: 'stateChanged', world, state: g.s })).toEqual(some({ province: 1 }));
});

test('the place that is looked at moves along with the selected corps', () => {
  const { s, corps } = game();
  const mine = corps('me', 'a', 1000);
  mine.at = 1;
  expect(select(some({ province: 0, corps: [mine.id] }), { type: 'stateChanged', world, state: s })).toEqual(some({ province: 1, corps: [mine.id] }));
  expect(select(some({ province: 0 }), { type: 'stateChanged', world, state: s })).toEqual(some({ province: 0 }));
});

test('closing the panel of a country closes the question about a war with it too', () => {
  const open = some({ province: 2, faction: 1, confirmWar: { on: 1, attack: null } });
  expect(select(open, { type: 'closeFaction' })).toEqual(some({ province: 2 }));
});

test('a list opens alone, closes with the same button and waits behind the panel of a country', () => {
  const open = select(some({ province: 1, corps: [7], page: 'raise' }), { type: 'list', list: 'army' });
  expect(open).toEqual(some({ list: 'army' }));
  expect(select(open, { type: 'list', list: 'army' })).toEqual(NOTHING_SELECTED);
  expect(select(open, { type: 'list', list: 'log' })).toEqual(some({ list: 'log' }));
  const country = select(open, { type: 'openFaction', faction: 1 });
  expect([shownList(open), shownList(country), shownList(select(country, { type: 'closeFaction' }))]).toEqual(['army', null, 'army']);
  // Hidden behind the country it is not "open": its button brings it back.
  expect(select(country, { type: 'list', list: 'army' })).toEqual(open);
  expect(select(open, { type: 'escape' })).toEqual(NOTHING_SELECTED);
});

test('a page of a province closes with Escape, once the work is done, and when the land is lost', () => {
  const { s } = game();
  const open = select(some({ province: 0 }), { type: 'page', page: 'raise' });
  expect(open).toEqual(some({ province: 0, page: 'raise' }));
  expect(select(open, { type: 'escape' })).toEqual(some({ province: 0 }));
  expect(select(open, { type: 'done' })).toEqual(some({ province: 0 }));
  expect(select(open, { type: 'stateChanged', world, state: s })).toBe(open);
  s.occupier[0] = 2;
  expect(select(open, { type: 'stateChanged', world, state: s })).toEqual(some({ province: 0 }));
});

describe('the page of the own country', () => {
  const opened = () => {
    const country = select(select(NOTHING_SELECTED, { type: 'openFaction', faction: 0 }), { type: 'country', page: 'build' });
    return select(country, { type: 'building', building: 'market' });
  };

  test('Escape goes from a building to the list, to the country, and out', () => {
    const steps = [opened()];
    for (let i = 0; i < 3; i++) steps.push(select(steps.at(-1)!, { type: 'escape' }));
    expect(steps).toEqual([some({ faction: 0, country: 'build', building: 'market' }), some({ faction: 0, country: 'build' }), some({ faction: 0 }), NOTHING_SELECTED]);
  });

  test('stays open while orders are given and turns go by', () => {
    const { s } = game();
    expect(select(opened(), { type: 'done' })).toEqual(opened());
    const page = opened();
    expect(select(page, { type: 'stateChanged', world, state: s })).toBe(page);
  });

  test('closes when another country is opened, or this one is closed or lost', () => {
    const { s } = game();
    expect(select(opened(), { type: 'openFaction', faction: 1 })).toEqual(some({ faction: 1 }));
    expect(select(opened(), { type: 'closeFaction' })).toEqual(NOTHING_SELECTED);
    expect(select(opened(), { type: 'country', page: 'tax' })).toEqual(some({ faction: 0, country: 'tax' }));
    s.factions[0]!.alive = false;
    expect(select(opened(), { type: 'stateChanged', world, state: s })).toEqual(NOTHING_SELECTED);
  });
});

test('the page for filling up a corps closes when it is done, dead, fighting or no longer at home', () => {
  const g = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, wars: ['me-other'] });
  const mine = g.corps('me', 'a', 1000);
  const open = select(some({ province: 0, corps: [mine.id] }), { type: 'page', page: 'reinforce' });
  expect(open.page).toBe('reinforce');
  const pageAfter = (change: () => void) => { change(); return select(open, { type: 'stateChanged', world, state: g.s }).page; };
  expect(select(open, { type: 'stateChanged', world, state: g.s })).toBe(open);
  expect([select(open, { type: 'done' }), select(open, { type: 'escape' })]).toEqual(Array(2).fill(some({ province: 0, corps: [mine.id] })));
  expect(pageAfter(() => { mine.engaged = true; })).toBeNull();
  mine.engaged = false;
  expect(pageAfter(() => { g.s.occupier[0] = 2; })).toBeNull();
  g.s.occupier[0] = 0;
  expect(pageAfter(() => { g.s.corps = []; })).toBeNull();
});

test('a corps in a fight keeps its panel but not its unfinished order', () => {
  const { s, corps } = game();
  const mine = corps('me', 'a', 1000, { engaged: true });
  expect(select(some({ province: 0, corps: [mine.id], action: 'attack' }), { type: 'stateChanged', world, state: s })).toEqual(some({ province: 0, corps: [mine.id] }));
});

test('a country that is gone closes its panel and the question about a war with it', () => {
  const { s } = game();
  const selected = some({ province: 2, faction: 1, confirmWar: { on: 1, attack: null } });
  expect(select(selected, { type: 'stateChanged', world, state: s })).toBe(selected);
  s.factions[1]!.alive = false;
  expect(select(selected, { type: 'stateChanged', world, state: s })).toEqual(some({ province: 2 }));
});

test('the question about a war is over once there is one', () => {
  const g = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, wars: ['me-other'] });
  expect(select(some({ faction: 1, confirmWar: { on: 1, attack: null } }), { type: 'stateChanged', world, state: g.s })).toEqual(some({ faction: 1 }));
});

test('demands for peace are dropped before anything else, and with the war itself', () => {
  const g = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, wars: ['me-other'] });
  const draft = { ...newDraft(0, 1), provinces: [1] };
  const drafting = select(some({ faction: 1 }), { type: 'draft', draft });
  expect(drafting).toEqual(some({ faction: 1, draft }));
  expect(select(drafting, { type: 'escape' })).toEqual(some({ faction: 1 }));
  expect(select(drafting, { type: 'done' })).toEqual(some({ faction: 1 }));
  expect(select(drafting, { type: 'stateChanged', world, state: g.s })).toBe(drafting);
  g.s.wars = [];
  expect(select(drafting, { type: 'stateChanged', world, state: g.s })).toEqual(some({ faction: 1 }));
});

test('a table in the war of an ally goes with its question', () => {
  const g = testGame({ links: 'a-b b-c', factions: { me: 'a', other: 'b', pal: 'c' }, alliances: ['me-pal'], wars: ['pal-other'], helpers: ['pal-other:me'] });
  g.s.parleys = [{ by: 2, on: 1, kind: 'demand', terms: null, demand: null, isAnswer: false }];
  const tables = [some({ draft: newDraft(0, 1, 2) }), some({ terms: { ...newTerms(1), parley: 2 } })];
  for (const open of tables) expect(select(open, { type: 'stateChanged', world, state: g.s })).toBe(open);
  g.s.parleys = [];
  for (const open of tables) expect(select(open, { type: 'stateChanged', world, state: g.s })).toEqual(some({}));
});

test('terms of a peace are dropped like demands, and hide the list', () => {
  const g = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, wars: ['me-other'] });
  const terms = newTerms(1);
  const talking = select(some({ faction: 1, list: 'log' }), { type: 'terms', terms });
  expect(talking).toEqual(some({ faction: 1, list: 'log', terms }));
  expect(shownList({ ...talking, faction: null })).toBeNull();
  for (const type of ['escape', 'done'] as const) expect(select(talking, { type })).toEqual(some({ faction: 1, list: 'log' }));
  expect(select(talking, { type: 'openFaction', faction: 1 }).terms).toBeNull();
  expect(select(talking, { type: 'stateChanged', world, state: g.s })).toBe(talking);
  g.s.wars = [];
  expect(select(talking, { type: 'stateChanged', world, state: g.s }).terms).toBeNull();
});

describe('several corps', () => {
  const army = () => {
    const g = testGame({ links: 'a-b b-c', factions: { me: 'a b', other: 'c' }, alliances: ['me-other'] });
    return { ...g, one: g.corps('me', 'a', 1000).id, two: g.corps('me', 'b', 2000).id, ally: g.corps('other', 'c', 500).id };
  };

  test('a box picks them all, and an empty one picks nothing', () => {
    const { s, one, two } = army();
    const before = some({ province: 2, faction: 1, action: 'move' });
    expect(select(before, { type: 'boxed', corps: [one, two], state: s })).toEqual(some({ corps: [one, two] }));
    expect(select(before, { type: 'boxed', corps: [two], state: s })).toEqual(some({ province: 1, corps: [two] }));
    expect(select(before, { type: 'boxed', corps: [], state: s })).toEqual(NOTHING_SELECTED);
  });

  test('one is added or taken out at a time', () => {
    const { s, one, two } = army();
    const both = select(some({ province: 0, corps: [one] }), { type: 'toggled', corps: two, state: s });
    expect(both).toEqual(some({ corps: [one, two] }));
    const left = select(both, { type: 'toggled', corps: one, state: s });
    expect(left).toEqual(some({ province: 1, corps: [two] }));
    expect(select(left, { type: 'toggled', corps: two, state: s })).toEqual(NOTHING_SELECTED);
  });

  test('corps of an ally never join the group', () => {
    const { s, one, ally } = army();
    expect(select(some({ province: 2, corps: [ally] }), { type: 'toggled', corps: one, state: s })).toEqual(some({ province: 0, corps: [one] }));
    const mine = some({ province: 0, corps: [one] });
    expect(select(mine, { type: 'toggled', corps: ally, state: s })).toBe(mine);
  });

  test('those that are lost leave the group; an order stays open while one can take it', () => {
    const { s, one, two } = army();
    const both = some({ corps: [one, two], action: 'attack' });
    expect(select(both, { type: 'stateChanged', world, state: s })).toBe(both);
    s.corps[0]!.engaged = true;
    expect(select(both, { type: 'stateChanged', world, state: s })).toBe(both);
    s.corps[1]!.engaged = true;
    expect(select(both, { type: 'stateChanged', world, state: s })).toEqual(some({ corps: [one, two] }));
    s.corps = s.corps.filter(({ id }) => id !== one);
    expect(select(both, { type: 'stateChanged', world, state: s })).toEqual(some({ province: 1, corps: [two] }));
  });
});

test('disbanding is asked about one own corps, and forgotten with it', () => {
  const g = game();
  const mine = g.corps('me', 'a', 1000);
  const open = some({ province: 0, corps: [mine.id], action: 'move' });
  const asked = select(open, { type: 'askDisband' });
  expect(asked).toEqual(some({ province: 0, corps: [mine.id], isDisbanding: true }));
  expect(select(asked, { type: 'stateChanged', world, state: g.s })).toBe(asked);
  expect(select(asked, { type: 'escape' })).toEqual(some({ province: 0, corps: [mine.id] }));
  expect(select(asked, { type: 'done' }).isDisbanding).toBe(false);
  expect(select(asked, { type: 'action', action: 'move' }).isDisbanding).toBe(false);
  expect(select(asked, { type: 'openFaction', faction: 1 }).isDisbanding).toBe(false);
  g.s.corps = [];
  expect(select(asked, { type: 'stateChanged', world, state: g.s })).toEqual(some({ province: 0 }));
  expect(select(some({ corps: [1, 2] }), { type: 'askDisband' })).toEqual(some({ corps: [1, 2] }));
});

test('leaving an alliance is asked about until something else is opened or the alliance is over', () => {
  const { s } = game();
  s.alliances = [{ sides: [0, 1], until: 30, since: 1 }];
  const asked = select(some({ faction: 1 }), { type: 'askLeave', faction: 1 });
  expect(asked).toEqual(some({ faction: 1, leaving: 1 }));
  expect(select(asked, { type: 'stateChanged', world, state: s })).toBe(asked);
  expect(select(asked, { type: 'escape' })).toEqual(some({ faction: 1 }));
  for (const event of [{ type: 'askLeave', faction: null }, { type: 'openFaction', faction: 0 }, { type: 'closeFaction' }, { type: 'picked', province: 0, corps: null, mode: 'countries', state: game().s }, { type: 'done' }] as const) expect(select(asked, event).leaving).toBeNull();
  s.alliances = [];
  expect(select(asked, { type: 'stateChanged', world, state: s })).toEqual(some({ faction: 1 }));
});

test('giving up a building is asked about until something else is picked or the work is over', () => {
  const { s } = game();
  s.works[0] = { building: 'market', left: 1, turns: 2, paid: 100 };
  const asked = select(some({ province: 0 }), { type: 'askCancel', province: 0 });
  expect(asked).toEqual(some({ province: 0, cancelling: 0 }));
  expect(select(asked, { type: 'stateChanged', world, state: s })).toBe(asked);
  expect(select(asked, { type: 'escape' })).toEqual(some({ province: 0 }));
  for (const event of [{ type: 'askCancel', province: null }, { type: 'openFaction', faction: 0 }, { type: 'page', page: 'raise' }, { type: 'picked', province: 0, corps: null, mode: 'countries', state: game().s }, { type: 'done' }] as const) expect(select(asked, event).cancelling).toBeNull();
  const inCountry = some({ faction: 0, country: 'build', building: 'market', cancelling: 0 });
  for (const event of [{ type: 'building', building: null }, { type: 'country', page: null }, { type: 'closeFaction' }] as const) expect(select(inCountry, event).cancelling).toBeNull();
  s.works[0] = null;
  expect(select(asked, { type: 'stateChanged', world, state: s }).cancelling).toBeNull();
});

describe('the question about going by sea', () => {
  const asked = () => select(some({ province: 0, corps: [1], action: 'move' }), { type: 'askSail', action: 'move', to: 3 });

  test('Escape closes it first and keeps the corps and the order that is being given', () => {
    expect(asked()).toEqual(some({ province: 0, corps: [1], action: 'move', confirmSail: { action: 'move', to: 3 } }));
    expect(select(asked(), { type: 'escape' })).toEqual(some({ province: 0, corps: [1], action: 'move' }));
    expect(select(asked(), { type: 'done' })).toEqual(some({ province: 0, corps: [1] }));
  });

  test('takes the place of the one about war, and goes when something else is chosen', () => {
    const war = some({ province: 0, corps: [1], action: 'attack', confirmWar: { on: 1, attack: 3 } });
    expect(select(war, { type: 'askSail', action: 'attack', to: 3 })).toEqual(some({ province: 0, corps: [1], action: 'attack', confirmSail: { action: 'attack', to: 3 } }));
    expect(select(asked(), { type: 'action', action: null })).toEqual(some({ province: 0, corps: [1] }));
    expect(select(asked(), { type: 'openFaction', faction: 1 }).confirmSail).toBeNull();
  });

  test('goes when no corps is left to send, or the one there is has to fight', () => {
    const { s, corps } = game();
    const mine = corps('me', 'a', 1000);
    const open = { ...asked(), corps: [mine.id] };
    expect(select(open, { type: 'stateChanged', world, state: s })).toBe(open);
    mine.engaged = true;
    expect(select(open, { type: 'stateChanged', world, state: s }).confirmSail).toBeNull();
    s.corps = [];
    expect(select(open, { type: 'stateChanged', world, state: s })).toEqual(some({ province: 0 }));
  });
});

test('a zone has no pages', () => {
  const { s, p } = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, seas: 'bay', seaLinks: 'a-bay' });
  expect(select(some({ province: p('bay'), page: 'raise' }), { type: 'stateChanged', world, state: s })).toEqual(some({ province: p('bay') }));
});

describe('the question about a vassal or a purchase', () => {
  const board = () => {
    const g = testGame({ links: 'a-b b-c b-d', factions: { me: 'a', vassal: 'b', ally: 'c', chief: 'd' }, chieftains: ['chief'], vassals: ['me-vassal'], alliances: ['me-ally'] });
    g.corps('me', 'a', 10_000);
    return g;
  };
  const asking = (act: RealmAct, on: number) => some({ faction: on, realm: { act, on } });

  test('opens over the panel of the country and goes before it', () => {
    const open = select(some({ faction: 2, leaving: 2, confirmWar: { on: 2, attack: null } }), { type: 'askRealm', act: 'askVassal', on: 2 });
    expect(open).toEqual(asking('askVassal', 2));
    expect(select(open, { type: 'escape' })).toEqual(some({ faction: 2 }));
    expect(select(open, { type: 'done' })).toEqual(some({ faction: 2 }));
    expect(select(open, { type: 'closeFaction' })).toEqual(NOTHING_SELECTED);
    expect(select(open, { type: 'openFaction', faction: 1 })).toEqual(some({ faction: 1 }));
    expect(select(open, { type: 'askWar', on: 2, attack: null })).toEqual(some({ faction: 2, confirmWar: { on: 2, attack: null } }));
  });

  test('closes when it can no longer be answered with yes', () => {
    const cases: [RealmAct, number, (g: ReturnType<typeof board>) => void, (g: ReturnType<typeof board>) => void][] = [
      ['askVassal', 2, () => {}, ({ s }) => { s.alliances = []; }],
      ['askVassal', 2, () => {}, (g) => { g.corps('ally', 'c', 90_000); }],
      ['releaseVassal', 1, () => {}, ({ s }) => { s.factions[1]!.lord = null; }],
      ['stopAnnex', 1, ({ s }) => { s.annexations = [{ by: 0, of: 1, left: 3, perTurn: 5, prices: {} }]; }, ({ s }) => { s.annexations = []; }],
      ['releaseVassal', 1, () => {}, ({ s }) => { s.factions[1]!.alive = false; }],
    ];
    for (const [act, on, prepare, spoil] of cases) {
      const g = board();
      prepare(g);
      const open = asking(act, on);
      const after = () => select(open, { type: 'stateChanged', world: g.w, state: g.s });
      expect([act, after()]).toEqual([act, open]);
      expect(after()).toBe(open);
      spoil(g);
      expect([act, after().realm]).toEqual([act, null]);
    }
  });

  test('the provinces to annex are chosen in a table that goes before the panel of the country', () => {
    const g = board();
    changeOpinion(g.w, g.s, 0, 1, 50);
    const annex = { of: 1, provinces: [1] };
    const open = select(some({ faction: 1, realm: { act: 'releaseVassal', on: 1 } }), { type: 'annex', annex });
    expect(open).toEqual(some({ faction: 1, annex }));
    expect(select(open, { type: 'escape' })).toEqual(some({ faction: 1 }));
    expect(select(open, { type: 'done' })).toEqual(some({ faction: 1 }));
    expect(select(open, { type: 'openFaction', faction: 2 })).toEqual(some({ faction: 2 }));
    const after = () => select(open, { type: 'stateChanged', world: g.w, state: g.s });
    expect(after()).toBe(open);
    changeOpinion(g.w, g.s, 0, 1, -1);
    expect(after()).toEqual(some({ faction: 1 }));
  });
});

describe('the small panel of a war', () => {
  const atWar = () => testGame({ links: 'a-b b-c', factions: { me: 'a', other: 'b', third: 'c' }, wars: ['me-other', 'third-me'] });

  test('opens beside whatever is there, closes with the same button and changes to another war', () => {
    const before = some({ province: 0, corps: [1], list: 'army', action: 'attack' });
    const open = select(before, { type: 'front', id: '0-1' });
    expect(open).toEqual({ ...before, front: '0-1' });
    expect(select(open, { type: 'front', id: '0-1' })).toEqual(before);
    expect(select(open, { type: 'front', id: '2-0' })).toEqual({ ...before, front: '2-0' });
    expect(select(open, { type: 'front', id: null })).toEqual(before);
  });

  test('makes room for a table, a country, a list and whatever is picked', () => {
    const open = some({ province: 0, front: '0-1' });
    const closing: SelectionEvent[] = [
      { type: 'draft', draft: newDraft(0, 1) }, { type: 'terms', terms: newTerms(1) },
      { type: 'openFaction', faction: 1 }, { type: 'list', list: 'log' }, { type: 'picked', province: 1, corps: null, mode: 'countries', state: game().s },
    ];
    expect(closing.map((event) => select(open, event).front)).toEqual(closing.map(() => null));
    // Whoever was turned down still sees why.
    expect(select(open, { type: 'done' })).toEqual(open);
  });

  test('Escape closes questions and tables first, then this, then the rest', () => {
    const steps = [select(select(some({ faction: 1, corps: [1], action: 'attack' }), { type: 'front', id: '0-1' }), { type: 'askWar', on: 2, attack: null })];
    for (let i = 0; i < 4; i++) steps.push(select(steps.at(-1)!, { type: 'escape' }));
    expect(steps.map(({ confirmWar, front, action, faction }) => [confirmWar !== null, front, action, faction])).toEqual([
      [true, '0-1', 'attack', 1], [false, '0-1', 'attack', 1], [false, null, 'attack', 1], [false, null, null, 1], [false, null, null, null],
    ]);
    const drafting = some({ front: '0-1', draft: newDraft(0, 1) });
    expect(select(drafting, { type: 'escape' })).toEqual(some({ front: '0-1' }));
    expect(select(some({ front: '0-1', terms: newTerms(1) }), { type: 'escape' })).toEqual(some({ front: '0-1' }));
  });

  test('is gone with the war', () => {
    const { s } = atWar();
    const open = some({ front: '0-1' });
    expect(select(open, { type: 'stateChanged', world, state: s })).toBe(open);
    expect(select(some({ front: '2-0' }), { type: 'stateChanged', world, state: s }).front).toBe('2-0');
    s.wars = s.wars.slice(1);
    expect(select(open, { type: 'stateChanged', world, state: s })).toEqual(NOTHING_SELECTED);
  });

  test('is also there for a war the player only helps in, as long as it helps', () => {
    const { s } = testGame({ links: 'a-b b-c', factions: { me: 'a', pal: 'b', foe: 'c' }, wars: ['pal-foe'], alliances: ['me-pal'], helpers: ['pal-foe:me'] });
    const open = some({ front: '1-2' });
    expect(select(open, { type: 'stateChanged', world, state: s })).toBe(open);
    s.wars[0]!.helpers = [[], []];
    expect(select(open, { type: 'stateChanged', world, state: s })).toEqual(NOTHING_SELECTED);
  });
});

describe('a click on the map goes by what it shows', () => {
  /** a and b are the player's, x another country's, "free" nobody's, and "bay" is the sea. */
  const board = () => testGame({ links: 'a-b b-x x-free', seas: 'bay', seaLinks: 'a-bay', factions: { me: 'a b', other: 'x' }, wars: ['me-other'] });
  const pick = (mode: MapMode, id: string, change: (g: ReturnType<typeof board>) => void = () => {}, corps: number | null = null) => {
    const g = board();
    change(g);
    return select(NOTHING_SELECTED, { type: 'picked', province: g.p(id), corps, mode, state: g.s });
  };

  test.each(MAP_MODES)('%s: a card opens its corps', (mode) => expect(pick(mode, 'a', () => {}, 7)).toEqual(some({ province: 0, corps: [7] })));
  test.each(MAP_MODES)('%s: the sea and land without a lord open what they always do', (mode) => {
    const { p } = board();
    expect([pick(mode, 'bay'), pick(mode, 'free')]).toEqual([some({ province: p('bay') }), some({ province: p('free') })]);
  });
  test('relations open the country, the own one as well', () => {
    expect([pick('relations', 'x'), pick('relations', 'b')]).toEqual([some({ faction: 1 }), some({ faction: 0 })]);
  });
  test('recruits open the page to raise a corps, stability the one about it, on own land that is held only', () => {
    const occupied = (g: ReturnType<typeof board>) => { g.s.occupier[g.p('b')] = 2; };
    expect([pick('recruits', 'b'), pick('stability', 'b')]).toEqual([some({ province: 1, page: 'raise' }), some({ province: 1, page: 'calm' })]);
    for (const mode of ['recruits', 'stability'] as const) expect([pick(mode, 'x'), pick(mode, 'b', occupied)]).toEqual([some({ province: 2 }), some({ province: 1 })]);
    const mine = (g: ReturnType<typeof board>) => { g.s.occupier[g.p('x')] = 1; };
    expect(pick('recruits', 'x', mine)).toEqual(some({ province: 2 }));
  });

  test('the map goes by the country that is open, and by the own one when there is none or it is gone', () => {
    const { s } = board();
    expect([viewedOf(some({ faction: 1 }), s), viewedOf(NOTHING_SELECTED, s)]).toEqual([1, 0]);
    s.factions[1]!.alive = false;
    expect(viewedOf(some({ faction: 1 }), s)).toBe(0);
  });
});
