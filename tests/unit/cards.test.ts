import { expect, test } from 'vitest';
import type { Bundle } from '../../src/core/packs/types.ts';
import type { View } from '../../src/core/view.ts';
import { cardAt, cardLayout, corpsInBox, markOf, placeCards, type CardBox } from '../../src/render/cards.ts';
import { Crossings } from '../../src/render/crossings.ts';
import { sceneOf, type Scene } from '../../src/render/scene.ts';
import { testGame } from '../helpers/world.ts';

const widthOf = (text: string, size: number) => text.length * size * 0.5;
const game = () => testGame({ links: 'home-open home-walled walled-behind', factions: { me: 'home', enemy: 'open walled behind' }, buildings: { walled: ['wall'], behind: ['wall'] }, wars: ['me-enemy'] });
/** Provinces lie 10 units apart on a line; the test map is "mid" from 1 and "near" from 2 pixels per unit. */
const view = (k: number, x = -50): View => ({ x, y: -100, k, w: 800, h: 600 });
const place = (scene: Scene, bundle: Bundle, at: View, share = 0) => placeCards(scene, bundle, at, widthOf, new Crossings(bundle.map), share);
const overlap = (a: CardBox, b: CardBox) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('two corps in one province are stacked without covering each other', () => {
  const { w, s, corps } = game();
  const [one, two] = [corps('me', 'home', 5000), corps('me', 'home', 900)];
  const boxes = place(sceneOf(w, s, []), w.bundle, view(1.5)).filter((box) => box.corps !== null);
  expect(boxes.map((box) => box.corps)).toEqual([one.id, two.id]);
  expect(overlap(boxes[0]!, boxes[1]!)).toBe(false);
  expect(boxes[1]!.y).toBeLessThan(boxes[0]!.y);
  for (const box of boxes) expect(cardAt(boxes, box.x + box.w / 2, box.y + box.h / 2)).toBe(box);
});

test('the frame of a card stands over its province, with the men on its right', () => {
  const { w, s, corps } = game();
  corps('me', 'home', 5000);
  const [box] = place(sceneOf(w, s, []), w.bundle, view(1.5));
  expect(box!.cx).toBe(75);
  expect([box!.x < box!.cx, box!.x + box!.w - box!.cx > box!.cx - box!.x]).toEqual([true, true]);
  expect(box!.y).toBeLessThan(box!.cy);
});

test('a corps with a rank has room for it on the left', () => {
  const { w, s, corps } = game();
  corps('me', 'home', 5000);
  const [plain] = place(sceneOf(w, s, []), w.bundle, view(1.5));
  s.corps[0]!.wins = 2;
  const [ranked] = place(sceneOf(w, s, []), w.bundle, view(1.5));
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
  expect(place(scene, w.bundle, view(1.5, 5000))).toEqual([]);
  expect(place(scene, w.bundle, view(0.5))).toEqual([]);
});

test('hidden provinces far away show their "?" at the near level only', () => {
  const { w, s, p } = game();
  const places = (k: number) => place(sceneOf(w, s, []), w.bundle, view(k)).map((box) => box.province);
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

/** The middle of a card, whatever its frame. */
const middleOf = (box: CardBox | undefined) => (box ? [box.x + box.w / 2, box.y + box.h / 2] : []);

test('a corps told to attack or to move stands half way along its arrow, and comes back with the order', () => {
  const { w, s, p, corps } = game();
  const mine = corps('me', 'home', 5000);
  const cards = () => place(sceneOf(w, s, []), w.bundle, view(1.5)).filter((box) => box.corps !== null);
  const [home] = cards();
  for (const type of ['attack', 'move'] as const) {
    s.owner[p('open')] = type === 'move' ? 1 : 2;
    mine.order = { type, to: p('open') };
    const [box] = cards();
    const [from, to] = [w.bundle.map.provinces[p('home')]!, w.bundle.map.provinces[p('open')]!];
    const [x, y] = middleOf(box);
    expect(x).toBeCloseTo(((from.x + to.x) / 2 + 50) * 1.5);
    expect(y).toBeCloseTo(((from.y + to.y) / 2 + 100) * 1.5);
    // It still stands where it stands.
    expect(box?.province).toBe(p('home'));
    expect(cardAt(cards(), x!, y!)?.corps).toBe(mine.id);
  }
  mine.order = null;
  expect(cards()).toEqual([home]);
});

test('on a long way the card stays on the part up to the next province', () => {
  const { w, s, p, corps } = testGame({ links: 'home-next next-last', factions: { me: 'home next last' } });
  const mine = corps('me', 'home', 5000);
  mine.order = { type: 'move', to: p('last') };
  const [box] = place(sceneOf(w, s, []), w.bundle, view(1.5)).filter((one) => one.corps !== null);
  const [from, next] = [w.bundle.map.provinces[p('home')]!, w.bundle.map.provinces[p('next')]!];
  expect(middleOf(box)[0]).toBeCloseTo(((from.x + next.x) / 2 + 50) * 1.5);
});

test('corps on the same way are stacked around the arrow, also when they go in opposite directions', () => {
  const { w, s, p, corps } = testGame({ links: 'home-next', factions: { me: 'home next' } });
  const [one, two, back] = [corps('me', 'home', 5000), corps('me', 'home', 900), corps('me', 'next', 900)];
  one.order = two.order = { type: 'move', to: p('next') };
  back.order = { type: 'move', to: p('home') };
  const boxes = place(sceneOf(w, s, []), w.bundle, view(1.5)).filter((box) => box.corps !== null);
  expect(boxes).toHaveLength(3);
  boxes.forEach((box, i) => boxes.slice(i + 1).forEach((other) => expect(overlap(box, other)).toBe(false)));
  const ys = boxes.flatMap(({ y, h }) => [y, y + h]);
  const { y } = w.bundle.map.provinces[p('home')]!;
  expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo((y + 100) * 1.5);
});

test('corps that fire from afar, defend or are foreign stay where they are', () => {
  const { w, s, p, corps } = game();
  const [guns, guard, foe] = [corps('me', 'home', 5000), corps('me', 'home', 900), corps('enemy', 'open', 900)];
  const cards = () => place(sceneOf(w, s, []), w.bundle, view(1.5));
  const before = cards().map(({ x, y }) => [x, y]);
  guns.engines = 2;
  guns.order = { type: 'bombard', to: p('walled') };
  guard.order = { type: 'defend' };
  foe.order = { type: 'attack', to: p('home') };
  expect(cards().map(({ x, y }) => [x, y])).toEqual(before);
});

/** The same corps on land and on a ship. */
const afloat = () => {
  const g = testGame({ links: 'home', factions: { me: 'home', enemy: '' }, wars: ['me-enemy'], seas: 'bay gulf', seaLinks: 'home-bay bay-gulf' });
  const boxesAt = (...at: string[]) => {
    g.s.corps = [];
    for (const place of at) g.corps('me', place, 5000);
    return place(sceneOf(g.w, g.s, []), g.w.bundle, view(1.5)).filter((box) => box.corps !== null);
  };
  return { ...g, boxesAt };
};

test('a corps on a ship has a larger card, which can be hit at the bow, the stern and the keel', () => {
  const { boxesAt } = afloat();
  const [ship] = boxesAt('bay');
  const [plain] = boxesAt('home');
  expect(ship!.w).toBeGreaterThan(plain!.w);
  expect(ship!.h).toBeGreaterThan(plain!.h);
  const layout = cardLayout(ship!);
  const [bow, stern, keel] = [ship!.cx + layout.right, ship!.cx - layout.left, ship!.cy + layout.frameH / 2 + layout.keel];
  expect([ship!.x + ship!.w, ship!.x, ship!.y + ship!.h].map(Math.round)).toEqual([bow, stern, keel].map(Math.round));
  expect(cardAt([ship!], bow - 1, ship!.cy)).toBe(ship);
  expect(cardAt([ship!], stern + 1, ship!.cy)).toBe(ship);
  expect(cardAt([ship!], ship!.cx, keel - 1)).toBe(ship);
});

test('ships in one zone do not cover each other', () => {
  const [one, two] = afloat().boxesAt('bay', 'bay');
  expect(overlap(one!, two!)).toBe(false);
});

test('a corps that sails on is shown between the two zones', () => {
  const g = afloat();
  const ship = g.corps('me', 'bay', 5000, { order: { type: 'move', to: g.p('gulf') } });
  const [box] = place(sceneOf(g.w, g.s, []), g.w.bundle, view(1.5)).filter(({ corps }) => corps === ship.id);
  // The zones lie at 0 and 10, seen from -50 with 1.5 pixels per unit.
  expect(box!.x + box!.w / 2).toBeCloseTo(82.5);
});

/** Where the only corps with a card is shown, in units of the map. */
const along = ({ w, s }: Pick<ReturnType<typeof testGame>, 'w' | 's'>, share: number) => {
  const [box] = place(sceneOf(w, s, []), w.bundle, view(1.5), share).filter((one) => one.corps !== null);
  const [x, y] = middleOf(box) as [number, number];
  return { x: x / 1.5 - 50, y: y / 1.5 - 100 };
};
const row = () => testGame({ links: 'home-next next-last', factions: { me: 'home next last' } });
const at = ({ w, p }: Pick<ReturnType<typeof testGame>, 'w' | 'p'>, id: string) => w.bundle.map.provinces[p(id)]!;

test('at the start of a turn a card stands where it always did', () => {
  const { w, s, p, corps } = game();
  s.owner[p('open')] = 2;
  corps('me', 'home', 5000).order = { type: 'attack', to: p('open') };
  corps('me', 'home', 900).order = { type: 'defend' };
  corps('me', 'home', 900);
  const scene = sceneOf(w, s, []);
  expect(place(scene, w.bundle, view(1.5), 0)).toEqual(placeCards(scene, w.bundle, view(1.5), widthOf, new Crossings(w.bundle.map)));
  const [going, ...staying] = place(scene, w.bundle, view(1.5), 0).toReversed();
  const later = place(scene, w.bundle, view(1.5), 0.5).toReversed();
  expect(later.slice(1)).toEqual(staying);
  expect(later[0]!.cx).toBeGreaterThan(going!.cx);
});

test('a corps that moves is at its goal when the turn is over', () => {
  const g = row();
  g.corps('me', 'home', 5000).order = { type: 'move', to: g.p('next') };
  expect(along(g, 0).x).toBeCloseTo((at(g, 'home').x + at(g, 'next').x) / 2);
  expect(along(g, 0.5).x).toBeCloseTo(at(g, 'home').x * 0.25 + at(g, 'next').x * 0.75);
  expect(along(g, 1).x).toBeCloseTo(at(g, 'next').x);
  expect(along(g, 1).y).toBeCloseTo(at(g, 'next').y);
});

test('a corps that attacks stops before its goal', () => {
  const g = game();
  g.corps('me', 'home', 5000).order = { type: 'attack', to: g.p('open') };
  expect(along(g, 1).x).toBeCloseTo(at(g, 'home').x * 0.3 + at(g, 'open').x * 0.7);
});

test('a fast corps goes as far as this turn takes it', () => {
  const g = row();
  const riders = g.corps('me', 'home', 5000);
  riders.units[0]!.class = 'horse';
  riders.order = { type: 'move', to: g.p('last') };
  expect(along(g, 0).x).toBeCloseTo((at(g, 'home').x + at(g, 'next').x) / 2);
  expect(along(g, 1).x).toBeCloseTo(at(g, 'last').x);
});

test('on a longer way it goes no further than the stop of this turn', () => {
  const g = row();
  g.corps('me', 'home', 5000).order = { type: 'move', to: g.p('last') };
  expect(along(g, 1).x).toBeCloseTo(at(g, 'next').x);
});

test('a corps that rests this turn does not move', () => {
  const g = row();
  Object.assign(g.corps('me', 'home', 5000), { order: { type: 'move', to: g.p('next') }, resting: true });
  expect(along(g, 1)).toEqual(along(g, 0));
});

test('corps that go in opposite directions part without a jump', () => {
  const { w, s, p, corps } = testGame({ links: 'home-next', factions: { me: 'home next' } });
  corps('me', 'home', 5000).order = { type: 'move', to: p('next') };
  corps('me', 'next', 900).order = { type: 'move', to: p('home') };
  const cards = (share: number) => place(sceneOf(w, s, []), w.bundle, view(1.5), share).filter((box) => box.corps !== null);
  const [start, soon, end] = [cards(0), cards(0.01), cards(1)];
  expect(soon.map(({ corps: id }) => id)).toEqual(start.map(({ corps: id }) => id));
  soon.forEach((box, i) => expect(Math.hypot(box.x - start[i]!.x, box.y - start[i]!.y)).toBeLessThan(1));
  expect(Math.sign(end[0]!.x - start[0]!.x)).toBe(-Math.sign(end[1]!.x - start[1]!.x));
});

test('a card on its way is picked where it is drawn', () => {
  const g = row();
  const mine = g.corps('me', 'home', 5000);
  mine.order = { type: 'move', to: g.p('next') };
  const { x, y } = along(g, 0.5);
  const boxes = place(sceneOf(g.w, g.s, []), g.w.bundle, view(1.5), 0.5);
  expect(cardAt(boxes, (x + 50) * 1.5, (y + 100) * 1.5)?.corps).toBe(mine.id);
});

test('something travels only when a corps goes somewhere this turn', () => {
  const g = row();
  const mine = g.corps('me', 'home', 5000);
  const travels = () => sceneOf(g.w, g.s, []).orders.some((order) => new Crossings(g.w.bundle.map).travels(order));
  expect(travels()).toBe(false);
  mine.order = { type: 'move', to: g.p('next') };
  expect(travels()).toBe(true);
  mine.resting = true;
  expect(travels()).toBe(false);
});
