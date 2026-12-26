import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { dateOf } from '../../core/calendar.ts';
import type { Calendar } from '../../core/packs/types.ts';
import { Icon } from '../art.tsx';
import { SPEEDS } from '../clock.ts';
import { useButtonKey } from '../keys.ts';
import type { RunningClock } from '../runningClock.ts';
import { dateWords, TEXT } from '../words.ts';

const nothing = () => {};
/** Draws again for what is read from the clock, once per change and not per frame. */
function useClock<T>(clock: RunningClock | null, read: (clock: RunningClock | null) => T): T {
  return useSyncExternalStore(useCallback((listener) => clock?.subscribe(listener) ?? nothing, [clock]), () => read(clock));
}

/** Days of this turn that are over. */
export const useDay = (clock: RunningClock | null): number => useClock(clock, (one) => one?.day ?? 0);

export function Today({ calendar, turn, clock }: { calendar: Calendar; turn: number; clock: RunningClock | null }) {
  return <span>{dateWords(dateOf(calendar, turn, useDay(clock)))}</span>;
}

interface Props { clock: RunningClock; isLocked: boolean; onToggle: () => void }

/** Lets the days run, stops them, and sets how fast they go. */
export function TimeBar({ clock, isLocked, onToggle }: Props) {
  const isRunning = useClock(clock, (one) => one?.isRunning ?? false);
  const speed = useClock(clock, (one) => one?.speed ?? 1);
  const barRef = useRef<HTMLElement>(null);
  const at = SPEEDS.indexOf(speed);
  const [slower, faster] = [SPEEDS[at - 1], SPEEDS[at + 1]];
  const toggleKey = useButtonKey('pause', isLocked, onToggle);
  const fasterKey = useButtonKey('faster', isLocked || !faster, () => faster && clock.setSpeed(faster));
  const slowerKey = useButtonKey('slower', isLocked || !slower, () => slower && clock.setSpeed(slower));

  // Every frame, so it goes past React.
  useEffect(() => {
    const paint = () => barRef.current?.style.setProperty('transform', `scaleX(${clock.share})`);
    paint();
    return clock.onFrame(paint);
  }, [clock]);

  const name = isRunning ? TEXT.time.stop : TEXT.time.run;
  return (
    <div className="time" role="group" aria-label={TEXT.time.name}>
      <button type="button" {...toggleKey} aria-label={name} title={name} disabled={isLocked} onClick={onToggle}><Icon name={isRunning ? 'pause' : 'play'} /></button>
      {SPEEDS.map((one) => (
        <button key={one} type="button" {...(one === faster ? fasterKey : one === slower ? slowerKey : {})} aria-pressed={one === speed} disabled={isLocked} onClick={() => clock.setSpeed(one)}>{TEXT.time.speed(one)}</button>
      ))}
      <span className="days"><i ref={barRef} /></span>
    </div>
  );
}
