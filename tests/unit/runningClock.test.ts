import { describe, expect, test, vi } from 'vitest';
import { RunningClock, type Frames } from '../../src/ui/runningClock.ts';

/** Frames that come when the test asks for them. */
function handFrames() {
  let now = 0;
  let last = 0;
  const waiting = new Map<number, (now: number) => void>();
  const frames: Frames = {
    request: (step) => { waiting.set(++last, step); return last; },
    cancel: (id) => void waiting.delete(id),
  };
  const run = (count: number, ms = 100) => {
    for (let i = 0; i < count; i++) {
      now += ms;
      const steps = [...waiting.values()];
      waiting.clear();
      for (const step of steps) step(now);
    }
  };
  return { frames, run, waiting };
}
const settled = () => new Promise((done) => setTimeout(done));

function make(endTurn: () => Promise<unknown> = () => new Promise(() => {})) {
  const hand = handFrames();
  const end = vi.fn(endTurn);
  return { ...hand, end, clock: new RunningClock(10, end, hand.frames) };
}

describe('the running clock', () => {
  test('it stands still until it is told to run', () => {
    const { clock, run, end, waiting } = make();
    run(100);
    expect([clock.day, clock.isRunning, end.mock.calls.length, waiting.size]).toEqual([0, false, 0, 0]);
  });

  test('days go by', () => {
    const { clock, run } = make();
    clock.toggle();
    run(26);
    expect(clock.day).toBe(2);
    expect(clock.share).toBeCloseTo(0.25);
  });

  test('it ends the turn once, and waits for it', () => {
    const { clock, run, end } = make();
    clock.toggle();
    run(101);
    expect(end).toHaveBeenCalledTimes(1);
    run(50);
    expect([end.mock.calls.length, clock.day, clock.share]).toEqual([1, 9, 1]);
  });

  test('after startTurn it runs on from day 0', async () => {
    const { clock, run, end } = make(async () => clock.startTurn());
    clock.toggle();
    run(101);
    await settled();
    expect([clock.day, clock.share, clock.isRunning]).toEqual([0, 0, true]);
    run(101);
    expect(end).toHaveBeenCalledTimes(2);
  });

  test.each([['came to nothing', () => Promise.resolve('failed')], ['broke', () => Promise.reject(new Error('no'))]])('a turn that %s stops it on the last day; running again tries again', async (_, endTurn) => {
    const { clock, run, end } = make(endTurn);
    clock.toggle();
    run(101);
    await settled();
    run(50);
    expect([clock.isRunning, clock.day, end.mock.calls.length]).toEqual([false, 9, 1]);
    clock.toggle();
    run(2);
    expect(end).toHaveBeenCalledTimes(2);
  });

  test('stopped while the turn is worked out, it stays stopped', async () => {
    const { clock, run, end } = make(async () => { clock.startTurn(); clock.stop(); });
    clock.toggle();
    run(101);
    await settled();
    run(200);
    expect([clock.isRunning, clock.day, end.mock.calls.length]).toEqual([false, 0, 1]);
  });

  test('while held no day goes by, and it goes on by itself afterwards', () => {
    const { clock, run, waiting } = make();
    clock.toggle();
    run(11);
    clock.hold(true);
    run(100);
    expect([clock.day, clock.isRunning, waiting.size]).toEqual([1, true, 0]);
    clock.hold(false);
    run(11);
    expect(clock.day).toBe(2);
  });

  test('a frame that comes a minute late counts for a quarter of a second', () => {
    const { clock, run } = make();
    clock.toggle();
    run(1);
    run(1, 60_000);
    expect(clock.share).toBeCloseTo(0.025);
  });

  test('setSpeed changes the pace and does not start it; toggle keeps the speed', () => {
    const { clock, run } = make();
    clock.setSpeed(5);
    run(20);
    expect([clock.day, clock.isRunning]).toEqual([0, false]);
    clock.toggle();
    clock.toggle();
    clock.toggle();
    expect([clock.speed, clock.isRunning]).toEqual([5, true]);
    run(11);
    expect(clock.day).toBe(5);
  });

  test('subscribers hear of days, speed and stopping, not of every frame', () => {
    const { clock, run } = make();
    const [changed, moved] = [vi.fn(), vi.fn()];
    clock.toggle();
    run(1);
    clock.subscribe(changed);
    clock.onFrame(moved);
    run(9);
    expect([changed.mock.calls.length, moved.mock.calls.length]).toEqual([0, 9]);
    run(1);
    expect(changed).toHaveBeenCalledTimes(1);
    clock.setSpeed(2);
    clock.setSpeed(2);
    expect(changed).toHaveBeenCalledTimes(2);
    clock.stop();
    clock.stop();
    expect(changed).toHaveBeenCalledTimes(3);
  });

  test('whoever no longer listens hears nothing', () => {
    const { clock } = make();
    const changed = vi.fn();
    clock.subscribe(changed)();
    clock.toggle();
    expect(changed).not.toHaveBeenCalled();
  });

  test('after dispose nothing runs and endTurn is not called', () => {
    const { clock, run, end, waiting } = make();
    clock.toggle();
    run(50);
    clock.dispose();
    run(200);
    clock.toggle();
    run(200);
    expect([end.mock.calls.length, waiting.size]).toEqual([0, 0]);
  });
});
