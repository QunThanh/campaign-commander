import { expect, test } from 'vitest';
import { panOf, WheelReader, type WheelInput } from '../../src/ui/wheel.ts';

const MAC_NOTCH = 4.000244140625;
const at = (timeStamp: number, change: Partial<WheelInput> = {}): WheelInput => ({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, timeStamp, ...change });
const first = (change: Partial<WheelInput>) => new WheelReader().read(at(0, change), 'auto');

test('a pinch always zooms', () => {
  for (const device of ['auto', 'touchpad', 'mouse'] as const) expect(new WheelReader().read(at(0, { deltaY: -3, ctrlKey: true }), device)).toBe('zoom');
});

test('the choice of the player goes before what the event looks like', () => {
  const reader = new WheelReader();
  expect(reader.read(at(0, { deltaY: 120 }), 'touchpad')).toBe('pan');
  expect(reader.read(at(1, { deltaX: 3, deltaY: 1 }), 'mouse')).toBe('zoom');
});

test.each([100, -100, 120, -120, 240, MAC_NOTCH, -3 * MAC_NOTCH])('a step of %s is the wheel of a mouse', (deltaY) => {
  expect(first({ deltaY })).toBe('zoom');
});

test('lines are the wheel of a mouse', () => {
  expect(first({ deltaY: 3, deltaMode: 1 })).toBe('zoom');
});

test.each([[3, 1], [0, 4], [0, -1], [120, 120], [-5, 0]])('%s across and %s down are two fingers', (deltaX, deltaY) => {
  expect(first({ deltaX, deltaY })).toBe('pan');
});

test('one gesture stays what it began as, until it rests', () => {
  const fingers = new WheelReader();
  expect(fingers.read(at(0, { deltaY: 7 }), 'auto')).toBe('pan');
  expect(fingers.read(at(16, { deltaY: 120 }), 'auto')).toBe('pan');
  expect(fingers.read(at(316, { deltaY: 120 }), 'auto')).toBe('zoom');
  expect(fingers.read(at(332, { deltaY: 7 }), 'auto')).toBe('zoom');
  expect(fingers.read(at(632, { deltaY: 7 }), 'auto')).toBe('pan');
});

test('what a touchpad and the surface of a mouse really sent are two fingers', () => {
  // Recorded on a Mac on 2027-01-01: time, deltaX, deltaY.
  const events = [[0, 0, -1], [8, 0, -2], [16, 0, -2], [32, 1, -2], [93, 1, -3], [118, 2, -2], [358, 1, 0], [366, 1, -1]] as const;
  const reader = new WheelReader();
  for (const [time, deltaX, deltaY] of events) expect(reader.read(at(time, { deltaX, deltaY }), 'auto')).toBe('pan');
});

test('a pinch in between does not turn two fingers into a wheel', () => {
  const reader = new WheelReader();
  expect(reader.read(at(0, { deltaY: 7 }), 'auto')).toBe('pan');
  expect(reader.read(at(16, { deltaY: 2, ctrlKey: true }), 'auto')).toBe('zoom');
  expect(reader.read(at(32, { deltaY: 120 }), 'auto')).toBe('pan');
});

test('a wheel that goes on after Ctrl was let go still zooms', () => {
  const reader = new WheelReader();
  expect(reader.read(at(0, { deltaY: 120, ctrlKey: true }), 'auto')).toBe('zoom');
  expect(reader.read(at(50, { deltaY: 120 }), 'auto')).toBe('zoom');
});

test('the window goes where the fingers go, whichever way the system scrolls', () => {
  // Natural scrolling sends a negative deltaX for fingers that go right: the land goes left then.
  expect(panOf(at(0, { deltaX: -10, deltaY: 4 }), true)).toEqual([-10, 4]);
  expect(panOf(at(0, { deltaX: 10, deltaY: -4 }), false)).toEqual([-10, 4]);
});
