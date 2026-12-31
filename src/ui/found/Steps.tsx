import { useEffect, useRef, type ReactNode } from 'react';
import { useSettled } from '../settled.ts';
import { TEXT } from '../words.ts';

const { found: LABEL } = TEXT;

/** The frame of every step in founding a country: its name and how far the player has come. It takes nothing in its first moment. */
export function Steps({ now, children }: { now: number; children: ReactNode }) {
  const isSettled = useSettled();
  const headRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (isSettled) headRef.current?.focus({ preventScroll: true });
  }, [isSettled]);
  const stepOf = (i: number) => (i < now ? 'done' : 'next');
  return (
    <main className="setup found" inert={!isSettled}>
      <div className="top">
        <h1 ref={headRef} tabIndex={-1}>{LABEL.name}</h1>
        <ol className="steps">
          {LABEL.steps.map((name, i) => <li key={name} className={i === now ? 'now' : stepOf(i)} aria-current={i === now ? 'step' : undefined}>{name}</li>)}
        </ol>
      </div>
      {children}
    </main>
  );
}
