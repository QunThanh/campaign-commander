import { tick, type Clock, type Speed } from './clock.ts';

export interface Frames { request(step: (now: number) => void): number; cancel(id: number): void }
export const screenFrames: Frames = { request: (step) => requestAnimationFrame(step), cancel: (id) => cancelAnimationFrame(id) };

/** The most a frame counts for, in ms: a computer that was asleep must not wake up a turn later. */
const MAX_FRAME = 250;

/** Lets the days of a turn go by and ends the turn after the last one. */
export class RunningClock {
  private readonly daysPerTurn: number;
  private readonly endTurn: () => Promise<unknown>;
  private readonly frames: Frames;
  private readonly listeners = new Set<() => void>();
  private readonly watchers = new Set<() => void>();
  private clock: Clock = { elapsed: 0, speed: 1, isRunning: false };
  private frame: number | null = null;
  /** When the last frame was, or null when time has only just begun to run. */
  private last: number | null = null;
  private isHeld = false;
  /** While a turn is worked out that this clock has ended. */
  private isEnding = false;
  private isGone = false;

  /** `endTurn` is called once when the days are over, and time stands until it has settled. */
  constructor(daysPerTurn: number, endTurn: () => Promise<unknown>, frames: Frames = screenFrames) {
    this.daysPerTurn = daysPerTurn;
    this.endTurn = endTurn;
    this.frames = frames;
  }

  /** Whole days gone by, 0 to daysPerTurn - 1. */
  get day(): number { return Math.min(this.daysPerTurn - 1, Math.floor(this.clock.elapsed)); }
  /** 0 to 1. */
  get share(): number { return this.clock.elapsed / this.daysPerTurn; }
  get speed(): Speed { return this.clock.speed; }
  /** Stays true while held. */
  get isRunning(): boolean { return this.clock.isRunning; }

  toggle(): void { this.set({ isRunning: !this.clock.isRunning }); }
  stop(): void { this.set({ isRunning: false }); }
  /** Does not start it. */
  setSpeed(speed: Speed): void { this.set({ speed }); }
  hold(isHeld: boolean): void {
    this.isHeld = isHeld;
    this.schedule();
  }
  /** Back to the first day. It goes on running if it was. */
  startTurn(): void {
    this.set({ elapsed: 0 });
    this.tellWatchers();
  }

  /** Another day, speed, or whether it runs. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
  /** Every time `share` has changed. */
  onFrame(listener: () => void): () => void {
    this.watchers.add(listener);
    return () => void this.watchers.delete(listener);
  }
  dispose(): void {
    this.isGone = true;
    this.listeners.clear();
    this.watchers.clear();
    this.schedule();
  }

  private set(change: Partial<Clock>): void {
    const { day, speed, isRunning } = this;
    this.clock = { ...this.clock, ...change };
    this.schedule();
    if (day === this.day && speed === this.speed && isRunning === this.isRunning) return;
    for (const listener of [...this.listeners]) listener();
  }

  private tellWatchers(): void {
    for (const watcher of [...this.watchers]) watcher();
  }

  /** Asks for the next frame exactly when time goes by. */
  private schedule(): void {
    const isGoing = this.clock.isRunning && !this.isHeld && !this.isEnding && !this.isGone;
    if (isGoing) {
      this.frame ??= this.frames.request(this.step);
      return;
    }
    if (this.frame !== null) this.frames.cancel(this.frame);
    this.frame = this.last = null;
  }

  private readonly step = (now: number): void => {
    this.frame = null;
    const ms = this.last === null ? 0 : Math.min(MAX_FRAME, Math.max(0, now - this.last));
    this.last = now;
    const { clock, isOver } = tick(this.clock, ms, this.daysPerTurn);
    // Before anybody hears of it, so that no second frame is asked for.
    this.isEnding = isOver;
    this.set(clock);
    this.tellWatchers();
    if (isOver) void this.finish();
  };

  private async finish(): Promise<void> {
    try {
      await this.endTurn();
    } catch {
      // Told where the turn was ended; here it only means that no new turn has begun.
    }
    this.isEnding = false;
    const hasNewTurn = this.clock.elapsed < this.daysPerTurn;
    if (hasNewTurn) return this.schedule();
    this.stop();
  }
}
