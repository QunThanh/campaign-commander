import { useEffect, useState } from 'react';
import type { SceneParts } from '../../core/packs/stories.ts';
import { Scene } from '../Scene.tsx';

/** One picture and the sentence that goes with it. */
export interface Shot { id: string; scene: SceneParts; text: string }

const SHOT_TIME = 3300;

/** The life before the campaign, as slowly moving pictures. */
export function Film({ shots, onEnd }: { shots: readonly Shot[]; onEnd: () => void }) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => (now + 1 < shots.length ? setNow(now + 1) : onEnd()), SHOT_TIME);
    return () => clearTimeout(timer);
  }, [now, onEnd, shots.length]);
  return (
    <div className="film">
      {/* The last picture stays below while the next one appears. */}
      {shots.map(({ id, scene, text }, i) => (i === now || i === now - 1) && <div key={id} className="shot"><Scene id={id} parts={scene} /><p>{text}</p></div>)}
    </div>
  );
}
