import { expect, test } from 'vitest';
import { placeLabels, type LabelItem } from '../../src/render/labels.ts';

const label = (text: string, x: number, priority: number): LabelItem => ({ text, x, y: 0, w: 40, h: 10, priority, size: 14 });
const texts = (items: LabelItem[]) => placeLabels(items).map((item) => item.text);

test('the higher priority wins when two labels overlap', () => {
  expect(texts([label('low', 0, 1), label('high', 30, 2)])).toEqual(['high']);
});

test('labels that do not touch all stay', () => {
  expect(texts([label('a', 0, 1), label('b', 41, 1)]).sort()).toEqual(['a', 'b']);
});

test('a dropped label does not block others', () => {
  expect(texts([label('top', 0, 3), label('dropped', 30, 2), label('kept', 60, 1)]).sort()).toEqual(['kept', 'top']);
});

test('equal priorities keep their order, so labels do not flicker', () => {
  expect(texts([label('first', 0, 1), label('second', 10, 1)])).toEqual(['first']);
});

test('a label moves to its next free position before being dropped', () => {
  const [, moved] = placeLabels([label('fixed', 0, 2), { ...label('mover', 10, 1), alternatives: [[15, 0], [0, 12]] }]);
  expect(moved).toMatchObject({ text: 'mover', x: 10, y: 12 });
});

test('labels keep clear of places that are already taken, or move aside', () => {
  const taken = [{ x: 0, y: 0, w: 60, h: 30 }];
  expect(placeLabels([label('covered', 10, 9), label('free', 60, 1)], taken).map((item) => item.text)).toEqual(['free']);
  expect(placeLabels([{ ...label('mover', 10, 1), alternatives: [[0, 25]] }], taken)).toMatchObject([{ x: 10, y: 25 }]);
});

test('labels without a usable position are skipped instead of hanging', () => {
  expect(texts([label('nan', NaN, 1), label('infinite', Infinity, 1), label('ok', 0, 1)])).toEqual(['ok']);
});

test('an empty list is fine', () => expect(placeLabels([])).toEqual([]));

test('stays fast with thousands of labels', () => {
  const many = Array.from({ length: 10_000 }, (_, i) => ({ ...label(String(i), (i % 100) * 50, 1), y: Math.floor(i / 100) * 12 }));
  const start = performance.now();
  expect(placeLabels(many)).toHaveLength(10_000);
  expect(performance.now() - start).toBeLessThan(200);
});
