import { useContext, useEffect, useRef, type RefObject } from 'react';
import { wheelFactor } from '../core/view.ts';
import { isScrollNatural } from './bridge.ts';
import { PreferencesContext } from './preferences.ts';
import { panOf, WheelReader } from './wheel.ts';

interface WheelActs {
  /** At a point of the stage, in CSS pixels. */
  zoom: (factor: number, x: number, y: number) => void;
  /** By how much the land on the screen moves. */
  pan: (dx: number, dy: number) => void;
}

/** Turns the wheel of a mouse, a pinch and two fingers over a map into what they do. */
export function useMapWheel(stageRef: RefObject<HTMLElement | null>, isOn: boolean, acts: WheelActs): void {
  const { preferences: { scroll } } = useContext(PreferencesContext);
  // Read when something happens, so that a gesture goes on when the map is drawn anew.
  const latestRef = useRef({ acts, scroll });
  useEffect(() => {
    latestRef.current = { acts, scroll };
  });
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !isOn) return;
    const reader = new WheelReader();
    let isNatural = true;
    // The player may come back from the settings of the system.
    const ask = () => void isScrollNatural().then((answer) => {
      isNatural = answer;
    });
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const latest = latestRef.current;
      if (reader.read(event, latest.scroll) === 'pan') return latest.acts.pan(...panOf(event, isNatural));
      const { left, top } = stage.getBoundingClientRect();
      latest.acts.zoom(wheelFactor(event), event.clientX - left, event.clientY - top);
    };
    ask();
    addEventListener('focus', ask);
    // React listens to the wheel without the right to stop the page from scrolling.
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      removeEventListener('focus', ask);
      stage.removeEventListener('wheel', onWheel);
    };
  }, [isOn, stageRef]);
}
