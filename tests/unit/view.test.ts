import { describe, expect, test } from 'vitest';
import { fit, homeView, isDetailed, isFar, levelWeights, lodOf, minZoom, panBy, resize, toScreen, toWorld, wheelFactor, zoomAt, type Limits, type View } from '../../src/core/view.ts';

const limits: Limits = { bounds: [0, 0, 1000, 1000], maxZoom: 12 };
const view: View = { x: 100, y: 200, k: 2, w: 800, h: 600 };

test('screen and world conversions are inverse', () => {
  const [x, y] = toWorld(view, 300, 200);
  expect([x, y]).toEqual([250, 300]);
  expect(toScreen(view, x, y)).toEqual([300, 200]);
});

test('zoom keeps the point under the cursor', () => {
  const before = toWorld(view, 300, 200);
  const after = toWorld(zoomAt(view, 1.5, 300, 200, limits), 300, 200);
  expect(after[0]).toBeCloseTo(before[0]);
  expect(after[1]).toBeCloseTo(before[1]);
});

test('zoom clamps to its minimum and maximum', () => {
  expect(zoomAt(view, 1e6, 0, 0, limits).k).toBe(12);
  expect(zoomAt(view, 1e-6, 0, 0, limits).k).toBeCloseTo(600 / 1070);
  expect(minZoom(view, limits)).toBeCloseTo(600 / 1070);
});

test('a wide map fits on screen too', () => {
  const wide: Limits = { bounds: [0, 0, 8192, 4096], maxZoom: 12 };
  const whole = fit({ ...view, w: 960, h: 770 }, wide.bounds, wide);
  expect(960 / whole.k).toBeGreaterThanOrEqual(8192);
});

test('pan moves by screen pixels and stops with the centre at the edge', () => {
  expect(panBy(view, 100, -50, limits)).toMatchObject({ x: 50, y: 225 });
  const far = panBy(view, -1e9, 1e9, limits);
  expect(toWorld(far, 400, 300)).toEqual([1000, 0]);
});

test('fit shows the whole box, centred', () => {
  const fitted = fit(view, [400, 400, 600, 500], limits);
  expect(fitted.k).toBe(4);
  expect(toWorld(fitted, 400, 300)).toEqual([500, 450]);
});

test('resize keeps the centre', () => {
  const resized = resize(view, 500, 400, limits);
  expect([resized.w, resized.h, resized.k]).toEqual([500, 400, 2]);
  expect(toWorld(resized, 250, 200)).toEqual(toWorld(view, 400, 300));
});

test('zero sized windows never produce NaN', () => {
  const none = fit({ ...view, w: 0, h: 0 }, [0, 0, 10, 10], limits);
  expect(Object.values(resize(none, 800, 600, limits)).every(Number.isFinite)).toBe(true);
  expect(resize(none, 800, 600, limits).k).toBeGreaterThan(0);
});

const ZOOM = { max: 36, names: 1.15, mid: 2, near: 3.4, close: 8.5 };
test('detail level thresholds', () => {
  const found = [1.1, 1.15, 1.9, 2, 3.4, 3.5, 8.4, 8.5].map((k) => lodOf(k, ZOOM));
  expect(found).toEqual(['countries', 'provinces', 'provinces', 'mid', 'mid', 'near', 'near', 'close']);
  expect(found.map(isFar)).toEqual([true, true, true, false, false, false, false, false]);
  expect(found.map(isDetailed)).toEqual([false, false, false, false, false, true, true, true]);
});

test('a map without the outer thresholds has neither the first level nor the last', () => {
  const { names: _names, ...noNames } = ZOOM;
  const { close: _close, ...noClose } = ZOOM;
  expect([lodOf(0.1, noNames), lodOf(36, noClose)]).toEqual(['provinces', 'near']);
  expect(levelWeights(0.1, noNames)).toEqual({ countries: 0, provinces: 1, mid: 0, close: 0 });
  expect(levelWeights(36, noClose)).toEqual({ countries: 0, provinces: 0, mid: 1, close: 0 });
});

test('levels next to each other blend around their threshold, and nowhere else', () => {
  for (let k = 0.05; k < 40; k *= 1.013) expect(Object.values(levelWeights(k, ZOOM)).reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 9);
  const half = expect.closeTo(0.5, 9);
  expect([1.15, 2, 8.5].map((k) => levelWeights(k, ZOOM))).toEqual([
    { countries: half, provinces: half, mid: 0, close: 0 }, { countries: 0, provinces: half, mid: half, close: 0 }, { countries: 0, provinces: 0, mid: half, close: half },
  ]);
  expect(levelWeights(2 * 1.036, ZOOM)).toEqual({ countries: 0, provinces: 0, mid: 1, close: 0 });
  expect(levelWeights(2 / 1.036, ZOOM)).toEqual({ countries: 0, provinces: 1, mid: 0, close: 0 });
  expect(levelWeights(3.4, ZOOM).mid).toBe(1);
});

describe('where a game begins', () => {
  const home: [number, number, number, number] = [400, 300, 700, 600];
  const map = { home, zoom: ZOOM };

  test('is the home of the map as long as cards can be seen there', () => {
    expect(homeView({ ...view, w: 1500, h: 1200 }, map, null, limits)).toEqual(fit({ ...view, w: 1500, h: 1200 }, home, limits));
  });

  test('is closer to the capital in a small window', () => {
    const small = { ...view, w: 300, h: 300 };
    const begun = homeView(small, map, [680, 320], limits);
    expect(begun.k).toBeCloseTo(2.08);
    const [x, y] = toScreen(begun, 680, 320);
    expect([x > 0, x < 300, y > 0, y < 300]).toEqual([true, true, true, true]);
    expect(lodOf(homeView(small, map, null, limits).k, ZOOM)).toBe('mid');
  });
});

const wheel = (deltaY: number, deltaMode = 0, ctrlKey = false) => wheelFactor({ deltaY, deltaMode, ctrlKey });

test('one wheel event never jumps', () => {
  for (const factor of [wheel(1200), wheel(-1200), wheel(3, 1), wheel(-30, 1), wheel(50, 0, true), wheel(-500, 0, true)]) {
    expect(factor).toBeGreaterThanOrEqual(1 / 1.35);
    expect(factor).toBeLessThanOrEqual(1.35);
  }
});

test('scrolling up zooms in, and pinching is stronger than scrolling', () => {
  expect(wheel(-100)).toBeGreaterThan(1);
  expect(wheel(100)).toBeLessThan(1);
  expect(wheel(-4, 0, true)).toBeGreaterThan(wheel(-4));
  expect(wheel(0)).toBe(1);
});
