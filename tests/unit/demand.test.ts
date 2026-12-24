import { expect, test } from 'vitest';
import { demandProblem } from '../../src/core/peace.ts';
import { warBetween } from '../../src/core/diplomacy.ts';
import { declareWar } from '../../src/core/peace.ts';
import { toggleProvince, viewDraft, type Draft } from '../../src/ui/demand.ts';
import { testGame } from '../helpers/world.ts';

/** I hold most of the enemy's land and have beaten its army, which is progress enough. Land lies in a row: home, near, mid, end, seat. */
const winning = () => {
  const g = testGame({ links: 'home-near near-mid mid-end end-seat', factions: { me: 'home', enemy: 'seat near mid end' } });
  g.corps('enemy', 'mid', 3000);
  declareWar(g.w, g.s, 0, 1);
  for (const id of ['seat', 'near', 'end']) g.s.occupier[g.p(id)] = 1;
  g.s.wars[0]!.stakes[1].killed = 3000;
  return g;
};
const draft = (...provinces: number[]): Draft => ({ from: 1, provinces, men: 0, money: 0 });

test('only provinces that can be added without a problem are offered', () => {
  const { w, s, p } = winning();
  const war = warBetween(s, 0, 1)!;
  const start = viewDraft(w, s, draft())!;
  expect(start).toMatchObject({ price: 0, problem: null });
  expect([...start.addable]).toEqual([p('near')]);
  const next = viewDraft(w, s, draft(p('near')))!;
  expect(next.price).toBeGreaterThan(0);
  for (let i = 0; i < 5; i++) expect(next.addable.has(i)).toBe(i !== p('near') && demandProblem(w, s, war, 0, draft(p('near'), i)) === null);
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
