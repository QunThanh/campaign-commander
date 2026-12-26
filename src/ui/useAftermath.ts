import { useCallback, useEffect, useRef, useState } from 'react';

/** What goes on between the end of a turn and its news: the battles on the map. */
export interface Aftermath {
  /** From the moment a turn is asked for until its news may be told: no pop-up and no ending. */
  isHeld: boolean;
  /** A scene is on and something waits for its end: the days stand and every key and click skips it. */
  isWatching: boolean;
  /** News that were still waiting for the end of a scene are told now. */
  hold(): void;
  /** The turn has failed, so there is nothing to tell. */
  release(): void;
  /** `length`: ms there is something to watch. `isUrgent`: the news stop the time. They are told when the scene is over. */
  begin(length: number, isUrgent: boolean, tell: () => void): void;
  skip(): void;
}

export function useAftermath(): Aftermath {
  const [isHeld, setIsHeld] = useState(false);
  const [isWatching, setIsWatching] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Tells the news of the scene that something waits for. */
  const endRef = useRef<(() => void) | null>(null);
  /** The same of a scene that nothing waits for. */
  const lateRef = useRef<(() => void) | null>(null);

  const release = useCallback(() => {
    clearTimeout(timerRef.current);
    endRef.current = lateRef.current = null;
    setIsHeld(false);
    setIsWatching(false);
  }, []);
  useEffect(() => () => clearTimeout(timerRef.current), []);

  const begin = useCallback((length: number, isUrgent: boolean, tell: () => void) => {
    release();
    if (!(length > 0)) return tell();
    if (!isUrgent) {
      const late = () => {
        lateRef.current = null;
        tell();
      };
      lateRef.current = late;
      timerRef.current = setTimeout(late, length);
      return;
    }
    const end = () => {
      release();
      tell();
    };
    endRef.current = end;
    timerRef.current = setTimeout(end, length);
    setIsHeld(true);
    setIsWatching(true);
  }, [release]);
  const hold = useCallback(() => {
    clearTimeout(timerRef.current);
    lateRef.current?.();
    setIsHeld(true);
  }, []);
  return { isHeld, isWatching, hold, release, begin, skip: useCallback(() => endRef.current?.(), []) };
}
