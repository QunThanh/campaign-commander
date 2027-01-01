// A mouse and a touchpad send the same kind of event, and Electron does not tell them apart.

export const SCROLL_DEVICES = ['auto', 'touchpad', 'mouse'] as const;
/** What the player scrolls with. `auto` leaves it to the events. */
export type ScrollDevice = (typeof SCROLL_DEVICES)[number];
export interface WheelInput { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean; timeStamp: number }

/** ms without an event after which a new gesture begins. What runs on after the fingers were lifted comes faster. */
const REST = 200;
/** Pixels of one step of a wheel on Windows, by the version of its driver. */
const STEPS = [100, 120];
/** The smallest step of a wheel on a Mac. Fingers send whole pixels there. */
const MAC_STEP = 4.000244140625;

function isMacStep(size: number): boolean {
  const steps = Math.round(size / MAC_STEP);
  return steps > 0 && !Number.isInteger(size) && Math.abs(size - steps * MAC_STEP) < 1e-6 * steps;
}

/** Whether an event looks like the wheel of a mouse, which moves in steps and only up or down. */
function isMouse({ deltaX, deltaY, deltaMode }: WheelInput): boolean {
  if (deltaMode !== 0) return true;
  if (deltaX !== 0 || deltaY === 0) return false;
  const size = Math.abs(deltaY);
  return STEPS.some((step) => size % step === 0) || isMacStep(size);
}

/** Says what each event of a wheel does. A gesture stays what it began as, so that a map that glides does not begin to zoom. */
export class WheelReader {
  private last = -Infinity;
  private kind: 'zoom' | 'pan' = 'pan';

  read(event: WheelInput, device: ScrollDevice): 'zoom' | 'pan' {
    const isNew = event.timeStamp - this.last > REST;
    this.last = event.timeStamp;
    if (isNew) this.kind = isMouse(event) ? 'zoom' : 'pan';
    // A pinch, or a wheel with Ctrl. What goes on afterwards is still what it was.
    if (event.ctrlKey) return 'zoom';
    if (device === 'auto') return this.kind;
    return device === 'mouse' ? 'zoom' : 'pan';
  }
}

/** By how much the land on the screen moves when two fingers move the window over it. `isNatural`: the system scrolls against the fingers' direction. */
export const panOf = ({ deltaX, deltaY }: WheelInput, isNatural: boolean): [dx: number, dy: number] => (isNatural ? [deltaX, deltaY] : [-deltaX, -deltaY]);
