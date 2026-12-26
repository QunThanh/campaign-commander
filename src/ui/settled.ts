import { useEffect, useState } from 'react';

/** Longer than the time between the two clicks of a double click. */
const SETTLE_TIME = 450;

/**
 * False in the first moment after `what` has appeared. The second click of a double click, or one tap of Space too many,
 * was meant for what stood there before.
 */
export function useSettled(what: unknown = null, time = SETTLE_TIME): boolean {
  const [settled, setSettled] = useState<{ what: unknown } | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettled({ what }), time);
    return () => clearTimeout(timer);
  }, [time, what]);
  return settled !== null && settled.what === what;
}
