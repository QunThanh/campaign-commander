import { screenFrames, type Frames } from './runningClock.ts';

/** Where the window goes. The land on the screen goes the other way. */
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as const;
export type Arrow = keyof typeof ARROWS;
export const isArrow = (key: string): key is Arrow => Object.hasOwn(ARROWS, key);

/** CSS pixels a second. */
const SPEED = 1100;
/** ms in which the speed comes most of the way to what it should be. */
const EASE = 60;
/** CSS pixels a second that nobody sees any more. */
const STILL = 5;
/** The most a frame counts for, in ms. */
const MAX_FRAME = 50;
/** What the first frame counts for, in ms, since there is none before it. */
const FIRST_FRAME = 16;

/** Moves the window over the map for as long as arrow keys are held. */
export class KeyGlide {
  private readonly move: (dx: number, dy: number) => void;
  private readonly frames: Frames;
  private readonly held = new Set<Arrow>();
  private speed: [number, number] = [0, 0];
  private frame: number | null = null;
  private last: number | null = null;

  /** `move` is told by how much the land on the screen moves. */
  constructor(move: (dx: number, dy: number) => void, frames: Frames = screenFrames) {
    this.move = move;
    this.frames = frames;
  }

  press(key: Arrow): void {
    this.held.add(key);
    this.frame ??= this.frames.request(this.step);
  }
  release(key: Arrow): void {
    this.held.delete(key);
    if (this.held.size > 0) this.frame ??= this.frames.request(this.step);
  }
  /** Lets go of every key at once, without running out. */
  stop(): void {
    this.held.clear();
    this.rest();
  }

  private rest(): void {
    if (this.frame !== null) this.frames.cancel(this.frame);
    this.frame = this.last = null;
    this.speed = [0, 0];
  }

  private aim(): [number, number] {
    let [x, y] = [0, 0];
    for (const key of this.held) {
      x += ARROWS[key][0];
      y += ARROWS[key][1];
    }
    const length = Math.hypot(x, y) || 1;
    return [(x / length) * SPEED, (y / length) * SPEED];
  }

  private readonly step = (now: number): void => {
    this.frame = null;
    const ms = this.last === null ? FIRST_FRAME : Math.min(MAX_FRAME, Math.max(0, now - this.last));
    this.last = now;
    const [aimX, aimY] = this.aim();
    const share = 1 - Math.exp(-ms / EASE);
    this.speed = [this.speed[0] + (aimX - this.speed[0]) * share, this.speed[1] + (aimY - this.speed[1]) * share];
    const isStill = aimX === 0 && aimY === 0 && Math.hypot(...this.speed) < STILL;
    if (isStill) return this.rest();
    this.move((-this.speed[0] * ms) / 1000, (-this.speed[1] * ms) / 1000);
    this.frame ??= this.frames.request(this.step);
  };
}
