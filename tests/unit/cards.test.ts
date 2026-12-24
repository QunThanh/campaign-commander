import { expect, test } from 'vitest';
import type { View } from '../../src/core/view.ts';
import { cardAt, corpsInBox, markOf, placeCards, type CardBox } from '../../src/render/cards.ts';
import { sceneOf } from '../../src/render/scene.ts';
import { testGame } from '../helpers/world.ts';

const widthOf = (text: string, size: number) => text.length * size * 0.5;
const game = () => testGame({ links: 'home-open home-walled walled-behind', factions: { me: 'home', enemy: 'open walled behind' }, buildings: { walled: ['wall'], behind: ['wall'] }, wars: ['me-enemy'] });
/** Provinces lie 10 units apart on a line; the test map is "mid" from 1 and "near" from 2 pixels per unit. */
const view = (k: number, x = -50): View => ({ x, y: -100, k, w: 800, h: 600 });
const overlap = (a: CardBox, b: CardBox) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('two corps in one province are stacked without covering each other', () => {
  const { w, s, corps } = game();
  const [one, two] = [corps('me', 'home', 5000), corps('me', 'home', 900)];
  const boxes = placeCards(sceneOf(w, s, []), w.bundle, view(1.5), widthOf).filter((box) => box.corps !== null);
  expect(boxes.map((box) => box.corps)).toEqual([one.id, two.id]);
  expect(overlap(boxes[0]!, boxes[1]!)).toBe(false);
  expect(boxes[1]!.y).toBeLessThan(boxes[0]!.y);
  for (const box of boxes) expect(cardAt(boxes, box.x + box.w / 2, box.y + box.h / 2)).toBe(box);
});

test('the frame of a card stands over its province, with the men on its right', () => {
  const { w, s, corps } = game();
  corps('me', 'home', 5000);
  const [box] = placeCards(sceneOf(w, s, []), w.bundle, view(1.5), widthOf);
  expect(box!.cx).toBe(75);
  expect([box!.x < box!.cx, box!.x + box!.w - box!.cx > box!.cx - box!.x]).toEqual([true, true]);
  expect(box!.y).toBeLessThan(box!.cy);
});

test('a corps with a rank has room for it on the left', () => {
  const { w, s, corps } = game();
  corps('me', 'home', 5000);
  const [plain] = placeCards(sceneOf(w, s, []), w.bundle, view(1.5), widthOf);
  s.corps[0]!.wins = 2;
  const [ranked] = placeCards(sceneOf(w, s, []), w.bundle, view(1.5), widthOf);
  expect(ranked!.cx - ranked!.x).toBeGreaterThan(plain!.cx - plain!.x + 5);
  expect([ranked!.cx, ranked!.x + ranked!.w]).toEqual([plain!.cx, plain!.x + plain!.w]);
});

test('the mark of a size is the last one its men reach', () => {
  const marks = [{ from: 0, mark: 'II' }, { from: 1000, mark: 'III' }, { from: 3000, mark: 'X' }];
  expect([1, 999, 1000, 2999, 3000, 90_000].map((men) => markOf(marks, men))).toEqual(['II', 'II', 'III', 'III', 'X', 'X']);
  expect(markOf([], 500)).toBe('');
});

test('a click where two cards almost touch goes to the one drawn last', () => {
  const box = (corps: number, y: number): CardBox => ({ corps, province: 0, x: 10, y, w: 60, h: 30 }) as CardBox;
  const boxes = [box(1, 40), box(2, 6)];
  expect(cardAt(boxes, 30, 38)?.corps).toBe(2);
  expect(cardAt(boxes, 30, 60)?.corps).toBe(1);
  expect(cardAt(boxes, 300, 60)).toBeNull();
});

test('nothing is placed outside the window or at the far level', () => {
  const { w, s, corps } = game();
  corps('me', 'home', 5000);
  const scene = sceneOf(w, s, []);
  expect(placeCards(scene, w.bundle, view(1.5, 5000), widthOf)).toEqual([]);
  expect(placeCards(scene, w.bundle, view(0.5), widthOf)).toEqual([]);
});

test('hidden provinces far away show their "?" at the near level only', () => {
  const { w, s, p } = game();
  const places = (k: number) => placeCards(sceneOf(w, s, []), w.bundle, view(k), widthOf).map((box) => box.province);
  expect(places(1.5)).toEqual([p('walled')]);
  expect(places(2.5)).toEqual([p('walled'), p('behind')]);
});

test('a box picks the own corps whose cards it touches, whichever way it was drawn', () => {
  const card = (corps: number | null, x: number, relation = 'self'): CardBox => ({ corps, province: 0, x, y: 10, w: 40, h: 20, item: { relation } }) as CardBox;
  const boxes = [card(1, 0), card(2, 100), card(3, 200), card(4, 100, 'ally'), card(null, 100, 'enemy')];
  expect(corpsInBox(boxes, [30, 0, 110, 15])).toEqual([1, 2]);
  expect(corpsInBox(boxes, [110, 15, 30, 0])).toEqual([1, 2]);
  expect(corpsInBox(boxes, [40, 30, 100, 60])).toEqual([1, 2]);
  expect(corpsInBox(boxes, [41, 0, 99, 60])).toEqual([]);
});
