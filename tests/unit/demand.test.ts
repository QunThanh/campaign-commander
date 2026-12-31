import { describe, expect, test } from 'vitest';
import { demandProblem } from '../../src/core/peace.ts';
import { warBetween } from '../../src/core/diplomacy.ts';
import { declareWar } from '../../src/core/peace.ts';
import { demandOf, newDraft, newTerms, setPart, talksOf, termsOf, toggleProvince, toggleTerm, viewDraft, viewTerms, type Draft, type TermsDraft } from '../../src/ui/demand.ts';
import { shippedRules, testGame, type Setup } from '../helpers/world.ts';

/** I hold most of the enemy's land and have beaten its army, which is progress enough. Land lies in a row: home, near, mid, end, seat. */
const winning = () => {
  const g = testGame({ links: 'home-near near-mid mid-end end-seat', factions: { me: 'home', enemy: 'seat near mid end' } });
  g.corps('enemy', 'mid', 3000);
  declareWar(g.w, g.s, 0, 1);
  for (const id of ['seat', 'near', 'end']) g.s.occupier[g.p(id)] = 1;
  g.s.wars[0]!.stakes[1].killed = 3000;
  return g;
};
const draft = (...provinces: number[]): Draft => ({ ...newDraft(0, 1), provinces });

test('only provinces that can be added without a problem are offered', () => {
  const { w, s, p } = winning();
  const war = warBetween(s, 0, 1)!;
  const start = viewDraft(w, s, draft())!;
  expect(start).toMatchObject({ price: 0, problem: null });
  expect([...start.addable]).toEqual([p('near')]);
  const next = viewDraft(w, s, draft(p('near')))!;
  expect(next.price).toBeGreaterThan(0);
  for (let i = 0; i < 5; i++) expect(next.addable.has(i)).toBe(i !== p('near') && demandProblem(w, s, war, 0, demandOf(w, s, draft(p('near'), i))) === null);
  expect(next.addable.has(p('mid'))).toBe(true);
});

test('a province in the middle takes those behind it along when it is dropped', () => {
  const { w, s, p } = winning();
  const all = draft(p('near'), p('mid'), p('end'));
  expect(toggleProvince(w, s, all, p('mid'))).toEqual(draft(p('near')));
  expect(toggleProvince(w, s, all, p('end'))).toEqual(draft(p('near'), p('mid')));
  expect(toggleProvince(w, s, draft(p('near')), p('mid'))).toEqual(draft(p('near'), p('mid')));
});

test('too few or too many men are a problem', () => {
  const { w, s } = winning();
  const problem = (men: number) => viewDraft(w, s, { ...draft(), men })?.problem;
  expect([problem(299), problem(300), problem(3001), problem(0.5)]).toEqual(['men', null, 'men', 'men']);
});

test('more money than they have is a problem', () => {
  const { w, s } = winning();
  s.factions[1]!.money = 500;
  const view = (money: number) => viewDraft(w, s, { ...draft(), money });
  expect([view(500)?.problem, view(501)?.problem, view(300)?.price]).toEqual([null, 'money', 1]);
});

test('nothing can be asked for before the war has gone far enough, or once it is over', () => {
  const { w, s, p } = winning();
  s.occupier = s.occupier.map(() => 0);
  s.wars[0]!.stakes[1].killed = 0;
  expect(viewDraft(w, s, draft(p('near')))).toMatchObject({ problem: 'progress' });
  expect(viewDraft(w, s, draft())?.addable.size).toBe(0);
  s.wars = [];
  expect(viewDraft(w, s, draft())).toBeNull();
});

test('making it a vassal takes half of the points and leaves less land to ask for', () => {
  const { w, s, p, corps } = winning();
  corps('me', 'home', 5000);
  // 17 points: 4 for the land, 4 for the money, and the last province costs 2 more.
  const asked = { ...draft(p('near'), p('mid')), money: 1200 };
  const plain = viewDraft(w, s, asked)!;
  const sworn = viewDraft(w, s, { ...asked, vassal: true })!;
  expect(plain.vassalPrice).toBeCloseTo(plain.points / 2, 9);
  expect(sworn.price).toBeCloseTo(plain.price + plain.points / 2, 9);
  expect(sworn.problem).toBeNull();
  expect([[...plain.addable], [...sworn.addable]]).toEqual([[p('end')], []]);
});

test('a country that is not weaker cannot be made a vassal, whatever else is asked for', () => {
  const g = testGame({ links: 'a-b', factions: { me: 'a', foe: 'b' }, wars: ['me-foe'] });
  const draft = newDraft(0, 1);
  g.corps('me', 'a', 20_000);
  expect(viewDraft(g.w, g.s, draft)?.canObey).toBe(true);
  g.corps('foe', 'b', 60_000);
  expect(viewDraft(g.w, g.s, draft)?.canObey).toBe(false);
});

test('it is told when a vassal would be stronger as soon as land goes back', () => {
  const g = testGame({ links: 'a-b b-c c-d d-e e-f f-g', factions: { me: 'a', foe: 'b c d e f g' } });
  declareWar(g.w, g.s, 0, 1);
  for (const id of ['b', 'c', 'd', 'e', 'f']) g.s.occupier[g.p(id)] = 1;
  g.corps('me', 'a', 1000);
  const asked = { ...newDraft(0, 1), vassal: true };
  expect(viewDraft(g.w, g.s, asked)).toMatchObject({ canObey: true, outgrows: true, problem: null });
  expect(viewDraft(g.w, g.s, { ...asked, vassal: false })?.outgrows).toBe(false);
  g.corps('me', 'a', 30_000);
  expect(viewDraft(g.w, g.s, asked)?.outgrows).toBe(false);
});

describe('terms of a peace before the war is won', () => {
  /** I hold far and seat is theirs; they hold near. */
  const even = () => {
    const g = testGame({ links: 'home-near near-far far-end end-seat', factions: { me: 'home near', enemy: 'seat far end' }, money: { me: 5000, enemy: 5000 }, tickets: { me: 1 } });
    declareWar(g.w, g.s, 0, 1);
    g.s.occupier[g.p('far')] = 1;
    g.s.occupier[g.p('near')] = 2;
    return g;
  };
  const wish = (more: Partial<TermsDraft> = {}): TermsDraft => ({ ...newTerms(1), ...more });

  test('only land that one side holds of the other can be asked for or given', () => {
    const { w, s, p } = even();
    expect(viewTerms(w, s, wish())).toMatchObject({ takeable: [p('far')], giveable: [p('near')], value: 0, lead: 0, problem: null });
    expect(viewTerms(w, s, wish({ take: [p('far')] }))).toMatchObject({ value: 2, chance: expect.closeTo(w.rules.peace.ceasefireChance(w, s, 0, 1) - 0.06, 9) });
    expect(toggleTerm(s, wish(), p('far'))).toEqual(wish({ take: [p('far')] }));
    expect(toggleTerm(s, wish({ take: [p('far')], give: [p('near')] }), p('near'))).toEqual(wish({ take: [p('far')] }));
    expect(toggleTerm(s, wish(), p('end'))).toEqual(wish());
  });

  test('money asked for and money offered are one sum', () => {
    const { w, s } = even();
    expect(termsOf(s, wish({ asked: 900, offered: 300 }))).toEqual({ take: [], give: [], money: 600 });
    expect(termsOf(s, wish({ offered: 300 })).money).toBe(-300);
    expect(viewTerms(w, s, wish({ asked: 5001 }))?.problem).toBe('money');
    expect(viewTerms(w, s, wish({ asked: 0.5 }))?.problem).toBe('badMoney');
    // A minus in one field is not an offer in the other.
    expect(viewTerms(w, s, wish({ asked: -5 }))?.problem).toBe('badMoney');
  });

  test('land that is no longer held falls out, and nothing is left once the war is over', () => {
    const { w, s, p } = even();
    s.occupier[p('far')] = 0;
    expect(termsOf(s, wish({ take: [p('far')], give: [p('near')] }))).toEqual({ take: [], give: [p('near')], money: 0 });
    s.wars = [];
    expect(viewTerms(w, s, wish())).toBeNull();
  });
});

describe('land for everybody who has helped', () => {
  const [ME, FOE, PAL, TWO] = [0, 1, 2, 3];
  /** `pal` and `two` have helped me and earned some points. Land lies in a row between us: home, near, mid, end, seat, with `two` beside the seat. */
  const shared = (more: Partial<Setup> = {}) => {
    const g = testGame({
      links: 'home-near near-mid mid-end end-seat pal-end pal-mid two-seat', factions: { me: 'home', foe: 'seat near mid end', pal: 'pal', two: 'two' }, alliances: ['me-pal', 'me-two'],
      wars: ['me-foe'], helpers: ['me-foe:pal', 'me-foe:two'], money: { foe: 900 }, ...more,
    });
    g.corps('foe', 'seat', 3000);
    for (const id of ['near', 'mid', 'end', 'seat']) g.s.occupier[g.p(id)] = ME + 1;
    // The chances and points are not what this is about.
    const { rules } = g.w;
    const points = [9, 0, 2, 3];
    const { claims, shares } = shippedRules().ai;
    g.w.rules = { ...rules, ai: { ...rules.ai, claims, shares }, peace: { ...rules.peace, landPrice: () => 2, score: (_w, _s, _war, faction) => ({ progress: 1, points: points[faction] ?? 0 }) } };
    return { ...g, points };
  };
  type Shared = ReturnType<typeof shared>;
  const partsOf = ({ w, s }: Shared, wish: Draft) => viewDraft(w, s, wish)!.parts.map(({ faction, provinces, money }) => [faction, [...provinces], money]);

  test('the part of the player comes first, those of the others are what the computer would choose of the rest', () => {
    const g = shared();
    const { w, s, p } = g;
    const start = newDraft(ME, FOE);
    // Two has more points, so it chooses before pal.
    expect(partsOf(g, start)).toEqual([[ME, [], 0], [TWO, [p('seat')], 300], [PAL, [expect.any(Number)], 0]]);
    const wish = toggleProvince(w, s, toggleProvince(w, s, start, p('near')), p('mid'));
    expect(partsOf(g, wish)).toEqual([[ME, [p('near'), p('mid')], 0], [TWO, [p('seat')], 300], [PAL, [p('end')], 0]]);
    // Somebody else had it, but the player chooses first.
    expect(viewDraft(w, s, wish)!.addable.has(p('end'))).toBe(true);
    expect(partsOf(g, toggleProvince(w, s, wish, p('end')))).toEqual([[ME, [p('near'), p('mid'), p('end')], 0], [TWO, [p('seat')], 300], [PAL, [], 600]]);
    expect(viewDraft(w, s, wish)).toMatchObject({ price: 4, points: 9, problem: null });
    expect(viewDraft(w, s, wish)!.parts.map(({ price, points, problem }) => [price, points, problem])).toEqual([[4, 9, null], [3, 3, null], [2, 2, null]]);
    expect(demandProblem(w, s, s.wars[0]!, ME, demandOf(w, s, wish))).toBeNull();
  });

  test('a part changed by hand stays as it is, but for land it cannot have any more', () => {
    const g = shared();
    const { w, s, p } = g;
    const mine = { ...newDraft(ME, FOE), provinces: [p('near')] };
    const open = { ...mine, tab: PAL };
    // Pal lets the end go and takes money.
    const [, , before] = partsOf(g, open);
    const changed = setPart(w, s, toggleProvince(w, s, open, (before![1] as number[])[0]!), { money: 200 });
    expect(partsOf(g, changed)).toEqual([[ME, [p('near')], 0], [TWO, [p('seat')], 300], [PAL, [], 200]]);
    const with_ = toggleProvince(w, s, changed, p('end'));
    expect(partsOf(g, with_)[2]).toEqual([PAL, [p('end')], 200]);
    // 2 for the land and two thirds of a point for the money are more than it has.
    expect(viewDraft(w, s, with_)).toMatchObject({ problem: 'points', points: 2 });
    expect(viewDraft(w, s, with_)!.parts.map(({ problem }) => problem)).toEqual([null, null, 'points']);
    expect(partsOf(g, { ...with_, tab: ME, provinces: [p('near'), p('mid'), p('end')] })).toEqual([[ME, [p('near'), p('mid'), p('end')], 0], [TWO, [p('seat')], 300], [PAL, [], 200]]);
  });

  test('a part of somebody else can have only what nobody has, and what is connected with its land', () => {
    const { w, s, p } = shared();
    const view = viewDraft(w, s, { ...newDraft(ME, FOE), provinces: [p('near')], tab: PAL, shares: [{ faction: TWO, provinces: [p('seat')], money: 0 }, { faction: PAL, provinces: [], money: 0 }] })!;
    expect([...view.addable].sort()).toEqual([p('mid'), p('end')].sort());
  });

  test('without helpers there is one part and nothing to share', () => {
    const { w, s, p } = winning();
    expect(viewDraft(w, s, draft(p('near')))?.parts).toHaveLength(1);
    expect(demandOf(w, s, draft(p('near')))).toEqual({ provinces: [p('near')], men: 0, money: 0, vassal: false });
  });

  test('in the war of an ally the player still chooses first, and the ally after it', () => {
    const g = shared({ wars: ['pal-foe'], helpers: ['pal-foe:me', 'pal-foe:two'] });
    const { w, s, p, points } = g;
    points.splice(0, 4, 5, 0, 4, 0);
    s.parleys = [{ by: PAL, on: FOE, kind: 'demand', terms: null, demand: { provinces: [], men: 0, money: 0 }, isAnswer: false }];
    const wish: Draft = { ...newDraft(ME, FOE, PAL), provinces: [p('near')], money: 300 };
    const [mine, pal] = partsOf(g, wish);
    expect(mine).toEqual([ME, [p('near')], 300]);
    expect([pal![0], (pal![1] as number[]).length]).toEqual([PAL, 2]);
    const demand = demandOf(w, s, wish);
    expect(demand.shares?.[0]).toEqual({ faction: ME, provinces: [p('near')], money: 300 });
    expect(demand.provinces).not.toContain(p('near'));
    expect(viewDraft(w, s, wish)).toMatchObject({ problem: null, canObey: false });
    expect(viewDraft(w, s, { ...wish, provinces: [p('near'), p('mid'), p('end')] })?.parts[0]?.problem).toBe('points');
    // The parley is over.
    s.parleys = [];
    expect(viewDraft(w, s, wish)).toBeNull();
  });
});

describe('terms with helpers', () => {
  const talking = () => {
    const g = testGame({
      links: 'home-near near-far far-end end-seat pal-end', factions: { me: 'home near', enemy: 'seat far end', pal: 'pal' }, alliances: ['me-pal'], wars: ['me-enemy'], helpers: ['me-enemy:pal'],
      money: { me: 5000, enemy: 5000 }, tickets: { me: 1 },
    });
    g.s.occupier[g.p('far')] = 1;
    g.s.occupier[g.p('end')] = 3;
    const { rules } = g.w;
    g.w.rules = { ...rules, peace: { ...rules.peace, score: (_w, _s, _war, faction) => ({ progress: 0.5, points: [9, 0, 2][faction] ?? 0 }) } };
    return g;
  };

  test('everybody has a seat, and a larger part makes a yes more likely', () => {
    const { w, s, p } = talking();
    const wish = (more: Partial<TermsDraft>) => viewTerms(w, s, { ...newTerms(1), ...more })!;
    expect(wish({}).seats.map(({ faction }) => faction)).toEqual([0, 2]);
    const chance = (more: Partial<TermsDraft>) => wish(more).seats[1]!.chance!;
    expect(chance({ take: [p('end')] })).toBeGreaterThan(chance({}));
    expect(chance({ helped: { 2: 300 } })).toBeGreaterThan(chance({}));
    expect(wish({ asked: 200, helped: { 2: 300 } })).toMatchObject({ terms: { money: 200, helped: [{ faction: 2, money: 300 }] } });
    expect(wish({ helped: { 2: 0 } }).terms).toEqual({ take: [], give: [], money: 0 });
    expect(wish({ helped: { 2: 0.5 } }).problem).toBe('badMoney');
  });

  test('without helpers nobody is asked', () => {
    const { w, s } = talking();
    s.wars[0]!.helpers = [[], []];
    expect(viewTerms(w, s, { ...newTerms(1), helped: { 2: 300 } })).toMatchObject({ seats: [], terms: { take: [], give: [], money: 0 } });
  });

  test('those of an ally begin as it has thought of them', () => {
    const g = testGame({ links: 'home-far far-end end-seat pal-end', factions: { me: 'home', enemy: 'seat far end', pal: 'pal' }, alliances: ['me-pal'], wars: ['pal-enemy'], helpers: ['pal-enemy:me'], money: { enemy: 5000 } });
    const { w, s, p } = g;
    s.occupier[p('far')] = 1;
    s.occupier[p('end')] = 3;
    const terms = { take: [p('end')], give: [], money: 600, helped: [{ faction: 0, money: 300 }] };
    s.parleys = [{ by: 2, on: 1, kind: 'terms', terms, demand: null, isAnswer: false }];
    const wish = talksOf(s.parleys[0]!);
    expect(wish).toEqual({ to: 1, parley: 2, take: [p('end')], give: [], asked: 600, offered: 0, helped: { 0: 300 } });
    expect(termsOf(s, wish)).toEqual(terms);
    expect(viewTerms(w, s, wish)).toMatchObject({ takeable: expect.arrayContaining([p('far'), p('end')]) });
    expect(talksOf({ ...s.parleys[0]!, terms: { take: [], give: [], money: -400 } })).toMatchObject({ asked: 0, offered: 400, helped: {} });
    s.parleys = [];
    expect(viewTerms(w, s, wish)).toBeNull();
  });
});
